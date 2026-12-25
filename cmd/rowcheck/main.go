// Command rowcheck reads a battle's source rows at their sources and gives each row one
// verdict: confirmed, not found, or cannot check.
//
// It fetches each row's address once, slowly (at most one request every 3 seconds a site, or
// slower when the site's robots.txt asks), and keeps every answer in a cache folder so a second
// run makes no request at all. It honors robots.txt and stops fetching a site that answers 403
// or 429. It splits each row's read at its elisions and looks for every part in the page's
// text, and it re-reads a row's coordinate from the page's coordinate line, from the
// OpenStreetMap element its derivation names, or for a sheet row from its bar ends and its map's
// published fit. A map element is read from the pinned offline extract and never from the
// OpenStreetMap API. A sheet row is held to 1 m and 1 degree.
//
// When a row's address is an OpenStreetMap element, the text at its address is the element's
// record in the pinned extract, and its read is looked for there the same way. The read must
// hold the element's own id, and the element its derivation names must be the address's
// element, a node of it, or a way that holds it.
//
// Text is compared after HTML entities are decoded, curly quotes and apostrophes are made
// straight, dashes are made hyphens, and all whitespace is removed. Nothing else is loosened:
// a changed word is not found.
//
// It writes one TSV line a row with the verdict, the reason, and whether the row goes to a
// fresh reader, who gets the address and the claim and nothing else. A row goes to a fresh
// reader when it cannot be checked, or when it is a grade 1 position row whose coordinate is
// not confirmed.
//
// Usage:
//
//	go run ./cmd/rowcheck -rows data/scenes/gettysburg-1863/rows.json -cache <dir> -out <file.tsv> \
//	    [-manifest <maps>/manifest.json -osm <maps>/gett-osm.json] [-fits <dir of fit files>]
//
// Fit files are read from maps/ beside the rows file unless -fits names another folder.
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"html"
	"io"
	"log"
	"math"
	"math/rand/v2"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/dcadolph/battlesight/internal/battles"
	"github.com/dcadolph/battlesight/internal/sheetfit"
)

// Fetch and compare settings.
const (
	userAgent      = "Mozilla/5.0 (compatible; rowcheck/1.0)"
	agentToken     = "rowcheck"
	siteGap        = 3 * time.Second
	coordTolerance = 0.0001
	maxBody        = 64 << 20
)

// Verdict is a row's one result.
type Verdict string

// The three verdicts.
const (
	Confirmed   Verdict = "confirmed"
	NotFound    Verdict = "not found"
	CannotCheck Verdict = "cannot check"
)

// main reads the flags and runs the check.
func main() {
	rowsPath := flag.String("rows", "", "rows file to check")
	cacheDir := flag.String("cache", "", "cache folder; every answer is kept here")
	out := flag.String("out", "", "TSV file to write, one line a row")
	sample := flag.Int("sample", 10, "how many confirmed rows to pick at random for a hand check")
	seed := flag.Int64("seed", 0, "seed for the random pick; 0 picks one from the clock")
	manifest := flag.String("manifest", "", "manifest that pins the map extract")
	osm := flag.String("osm", "", "offline OpenStreetMap extract that map elements are read from")
	fits := flag.String("fits", "", "folder of <map>.fit.json files that sheet rows are recomputed "+
		"through; maps/ beside the rows file when empty")
	flag.Parse()
	if *rowsPath == "" || *cacheDir == "" || *out == "" {
		log.Fatal("rowcheck: -rows, -cache, and -out are required")
	}
	c, err := offlineChecker(*manifest, *osm, fitsDir(*rowsPath, *fits))
	if err != nil {
		log.Fatalf("rowcheck: %v", err)
	}
	if err := run(c, *rowsPath, *cacheDir, *out, *sample, *seed); err != nil {
		log.Fatalf("rowcheck: %v", err)
	}
}

// fitsDir returns the folder of fit files: the one given, or maps/ beside the rows file.
func fitsDir(rowsPath, fits string) string {
	if fits != "" {
		return fits
	}
	return filepath.Join(filepath.Dir(rowsPath), "maps")
}

// offlineChecker returns a checker holding the pinned extract and the published fits. An
// extract is read only when the manifest pins it byte for byte.
func offlineChecker(manifest, osm, fits string) (*Checker, error) {
	c := &Checker{Bounds: sheetfit.DefaultBounds()}
	if osm != "" {
		if manifest == "" {
			return nil, errors.New("-osm needs -manifest to pin the extract")
		}
		m, err := sheetfit.ReadManifest(manifest)
		if err != nil {
			return nil, err
		}
		if err := m.PinFile(osm); err != nil {
			return nil, err
		}
		if c.OSM, err = sheetfit.ReadExtract(osm); err != nil {
			return nil, err
		}
	}
	if fits != "" {
		var err error
		if c.Fits, err = sheetfit.LoadFits(fits); err != nil {
			return nil, err
		}
	}
	return c, nil
}

// run checks every row of the rows file, writes the TSV, and prints the counts.
func run(c *Checker, rowsPath, cacheDir, out string, sample int, seed int64) error {
	rows, err := battles.ReadRowsDraft(rowsPath)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(cacheDir, 0o755); err != nil {
		return fmt.Errorf("cache folder: %w", err)
	}
	f := NewFetcher(cacheDir, os.Stderr)
	c.Get = f.Get
	results := c.Check(rows)
	if err := writeTSV(out, results); err != nil {
		return err
	}
	counts := map[Verdict]int{}
	fresh := 0
	for _, r := range results {
		counts[r.Verdict]++
		if r.Fresh {
			fresh++
		}
	}
	fmt.Printf("rows: %d\n", len(results))
	fmt.Printf("confirmed: %d\n", counts[Confirmed])
	fmt.Printf("not found: %d\n", counts[NotFound])
	fmt.Printf("cannot check: %d\n", counts[CannotCheck])
	fmt.Printf("to a fresh reader: %d\n", fresh)
	fmt.Printf("requests: %d\n", f.Requests())
	for _, host := range sortedKeys(f.refused) {
		fmt.Printf("site refused: %s answered %d\n", host, f.refused[host])
	}
	for _, host := range sortedKeys(f.blocked) {
		fmt.Printf("robots.txt forbids: %s, %d addresses not fetched\n", host, len(f.blocked[host]))
	}
	if seed == 0 {
		seed = time.Now().UnixNano()
	}
	fmt.Printf("sample seed: %d\n", seed)
	for _, r := range pickConfirmed(results, sample, seed) {
		fmt.Printf("sample: %s %s\n", r.Row.ID, address(r.Row))
	}
	return nil
}

// sortedKeys returns a map's keys in order.
func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	return keys
}

// pickConfirmed picks n confirmed results at random from the seed, in the order picked.
func pickConfirmed(results []Result, n int, seed int64) []Result {
	var confirmed []Result
	for _, r := range results {
		if r.Verdict == Confirmed {
			confirmed = append(confirmed, r)
		}
	}
	rng := rand.New(rand.NewPCG(uint64(seed), 0))
	rng.Shuffle(len(confirmed), func(i, j int) { confirmed[i], confirmed[j] = confirmed[j], confirmed[i] })
	return confirmed[:min(n, len(confirmed))]
}

// Page is what one fetch of an address gave.
type Page struct {
	// URL is the address asked for.
	URL string `json:"url"`
	// Final is the address the answer came from after redirects.
	Final string `json:"final,omitempty"`
	// Status is the HTTP status, or 0 when no answer came.
	Status int `json:"status"`
	// Err says why no answer came, or why the address was not fetched.
	Err string `json:"error,omitempty"`
	// Robots reports that robots.txt forbids the address, so it was not fetched.
	Robots bool `json:"-"`
	// Refused is the status a site refused with, 403 or 429, once it has refused.
	Refused int `json:"-"`
	// Body is the answer's body.
	Body []byte `json:"-"`
}

// Opened reports that the address answered 200.
func (p Page) Opened() bool {
	return p.Status == http.StatusOK && p.Err == "" && !p.Robots && p.Refused == 0
}

// Problem says why a page did not open, for a reason column.
func (p Page) Problem() string {
	switch {
	case p.Refused != 0:
		return fmt.Sprintf("site refused with %d", p.Refused)
	case p.Robots:
		return "robots: robots.txt forbids the address"
	case p.Err != "":
		return "address did not open: " + p.Err
	case p.Status != http.StatusOK:
		return fmt.Sprintf("address did not open: status %d", p.Status)
	}
	return ""
}

// Fetcher fetches addresses slowly, honors robots.txt, and caches every answer on disk.
type Fetcher struct {
	// Client is the HTTP client requests go through.
	Client *http.Client
	// CacheDir is the folder answers are kept in.
	CacheDir string
	// Gap is the least time between two requests to one site.
	Gap time.Duration
	// Sleep waits, and is replaced in tests.
	Sleep func(time.Duration)
	// Now tells the time, and is replaced in tests.
	Now func() time.Time
	// Log takes one progress line a request.
	Log io.Writer
	// counter counts the requests that reach the network.
	counter *countingTransport
	// memo holds the pages already read this run.
	memo map[string]Page
	// last is when each site was last asked.
	last map[string]time.Time
	// robots holds each site's parsed robots.txt.
	robots map[string]Robots
	// refused maps a site that answered 403 or 429 to that status.
	refused map[string]int
	// blocked maps a site to the paths its robots.txt forbade.
	blocked map[string][]string
}

// NewFetcher returns a fetcher that caches in dir and logs to w.
func NewFetcher(dir string, w io.Writer) *Fetcher {
	ct := &countingTransport{base: http.DefaultTransport}
	return &Fetcher{
		Client:   &http.Client{Transport: ct, Timeout: 120 * time.Second},
		CacheDir: dir, Gap: siteGap, Sleep: time.Sleep, Now: time.Now, Log: w,
		counter: ct, memo: map[string]Page{}, last: map[string]time.Time{},
		robots: map[string]Robots{}, refused: map[string]int{}, blocked: map[string][]string{},
	}
}

// Requests returns how many requests reached the network.
func (f *Fetcher) Requests() int {
	return f.counter.n
}

// countingTransport sets the user agent on every request, redirects included, and counts them.
type countingTransport struct {
	// base sends the request.
	base http.RoundTripper
	// n is how many requests were sent.
	n int
}

// RoundTrip sends one request with the user agent and counts it.
func (t *countingTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	req = req.Clone(req.Context())
	req.Header.Set("User-Agent", userAgent)
	t.n++
	return t.base.RoundTrip(req)
}

// Get returns the page at raw: from this run's memory, from the cache, or by one slow request
// that robots.txt allows. A site that has refused is not asked again, and every page from it
// reads as refused.
func (f *Fetcher) Get(raw string) Page {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return Page{URL: raw, Err: "address does not parse"}
	}
	if s := f.refused[u.Host]; s != 0 {
		return Page{URL: raw, Refused: s}
	}
	if p, ok := f.memo[raw]; ok {
		return p
	}
	if p, ok := f.readCache(raw); ok {
		f.memo[raw] = p
		f.noteRefusal(u.Host, p)
		return f.Get(raw)
	}
	rb := f.robotsFor(u)
	if rb.Unreachable != "" {
		p := Page{URL: raw, Err: "robots.txt did not open: " + rb.Unreachable}
		f.memo[raw] = p
		return p
	}
	path := u.EscapedPath()
	if u.RawQuery != "" {
		path += "?" + u.RawQuery
	}
	if !rb.Allowed(path) {
		f.blocked[u.Host] = appendUnique(f.blocked[u.Host], path)
		p := Page{URL: raw, Robots: true}
		f.memo[raw] = p
		return p
	}
	p := f.fetch(u, max(f.Gap, rb.Delay))
	p.URL = raw
	f.writeCache(p)
	f.memo[raw] = p
	f.noteRefusal(u.Host, p)
	return f.Get(raw)
}

// appendUnique appends s to list unless list holds it.
func appendUnique(list []string, s string) []string {
	if slices.Contains(list, s) {
		return list
	}
	return append(list, s)
}

// noteRefusal records a site that answered 403 or 429.
func (f *Fetcher) noteRefusal(host string, p Page) {
	if p.Status == http.StatusForbidden || p.Status == http.StatusTooManyRequests {
		f.refused[host] = p.Status
	}
}

// robotsFor returns the robots rules for u's site, reading its robots.txt through the cache.
// Redirects are followed. A robots.txt that is missing allows everything. One that cannot be
// read for any other reason forbids everything, and says why.
func (f *Fetcher) robotsFor(u *url.URL) Robots {
	if rb, ok := f.robots[u.Host]; ok {
		return rb
	}
	raw := u.Scheme + "://" + u.Host + "/robots.txt"
	p, ok := f.readCache(raw)
	if !ok {
		p = f.fetch(&url.URL{Scheme: u.Scheme, Host: u.Host, Path: "/robots.txt"}, f.Gap)
		p.URL = raw
		f.writeCache(p)
	}
	var rb Robots
	switch {
	case p.Status >= 200 && p.Status < 300:
		rb = ParseRobots(string(p.Body), agentToken)
	case p.Status >= 400 && p.Status < 500:
		rb = Robots{}
	case p.Err != "":
		rb = Robots{Unreachable: p.Err}
	default:
		rb = Robots{Unreachable: fmt.Sprintf("status %d", p.Status)}
	}
	f.robots[u.Host] = rb
	return rb
}

// fetch makes one request to u after waiting out the site's gap.
func (f *Fetcher) fetch(u *url.URL, gap time.Duration) Page {
	if last, ok := f.last[u.Host]; ok {
		if wait := last.Add(gap).Sub(f.Now()); wait > 0 {
			f.Sleep(wait)
		}
	}
	defer func() { f.last[u.Host] = f.Now() }()
	raw := u.String()
	_, _ = fmt.Fprintf(f.Log, "fetch %d %s\n", f.counter.n+1, raw)
	p := Page{URL: raw}
	req, err := http.NewRequest(http.MethodGet, raw, nil)
	if err != nil {
		p.Err = err.Error()
		return p
	}
	resp, err := f.Client.Do(req)
	if err != nil {
		p.Err = err.Error()
		return p
	}
	defer func() { _ = resp.Body.Close() }()
	p.Status = resp.StatusCode
	p.Final = resp.Request.URL.String()
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBody))
	if err != nil {
		p.Err = "read body: " + err.Error()
	}
	p.Body = body
	return p
}

// cachePath returns the cache file stem for an address.
func (f *Fetcher) cachePath(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return filepath.Join(f.CacheDir, hex.EncodeToString(sum[:]))
}

// readCache returns the cached page for raw, if there is one.
func (f *Fetcher) readCache(raw string) (Page, bool) {
	stem := f.cachePath(raw)
	meta, err := os.ReadFile(stem + ".json")
	if err != nil {
		return Page{}, false
	}
	var p Page
	if err := json.Unmarshal(meta, &p); err != nil || p.URL != raw {
		return Page{}, false
	}
	body, err := os.ReadFile(stem + ".body")
	if err != nil {
		return Page{}, false
	}
	p.Body = body
	return p, true
}

// writeCache keeps a page in the cache, failures included, so a second run asks nothing. A
// cache that cannot be written is logged and the run goes on.
func (f *Fetcher) writeCache(p Page) {
	stem := f.cachePath(p.URL)
	meta, err := json.Marshal(p)
	if err == nil {
		err = os.WriteFile(stem+".body", p.Body, 0o644)
	}
	if err == nil {
		err = os.WriteFile(stem+".json", meta, 0o644)
	}
	if err != nil {
		_, _ = fmt.Fprintf(f.Log, "cache %s: %v\n", p.URL, err)
	}
}

// Robots holds the rules of one robots.txt group that apply to this program.
type Robots struct {
	// rules holds the allow and disallow lines.
	rules []robotsRule
	// Delay is the group's crawl delay.
	Delay time.Duration
	// Unreachable says why the site's robots.txt could not be read, which forbids every path.
	Unreachable string
}

// robotsRule is one allow or disallow line.
type robotsRule struct {
	// allow reports an Allow line.
	allow bool
	// pattern is the path pattern, with * and a closing $ as robots.txt uses them.
	pattern string
}

// ParseRobots reads the groups of a robots.txt that name agent, or the * groups when none do.
func ParseRobots(body, agent string) Robots {
	type group struct {
		agents []string
		rb     Robots
	}
	var groups []*group
	var cur *group
	lastWasAgent := false
	for _, line := range strings.Split(body, "\n") {
		if i := strings.IndexByte(line, '#'); i >= 0 {
			line = line[:i]
		}
		key, val, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		key, val = strings.ToLower(strings.TrimSpace(key)), strings.TrimSpace(val)
		switch key {
		case "user-agent":
			if cur == nil || !lastWasAgent {
				cur = &group{}
				groups = append(groups, cur)
			}
			cur.agents = append(cur.agents, strings.ToLower(val))
			lastWasAgent = true
			continue
		case "allow", "disallow":
			if cur != nil && val != "" {
				cur.rb.rules = append(cur.rb.rules, robotsRule{allow: key == "allow", pattern: val})
			}
		case "crawl-delay":
			if s, err := strconv.ParseFloat(val, 64); cur != nil && err == nil && s > 0 {
				cur.rb.Delay = time.Duration(s * float64(time.Second))
			}
		}
		lastWasAgent = false
	}
	merge := func(match func(string) bool) (Robots, bool) {
		var rb Robots
		found := false
		for _, g := range groups {
			if slices.ContainsFunc(g.agents, match) {
				found = true
				rb.rules = append(rb.rules, g.rb.rules...)
				rb.Delay = max(rb.Delay, g.rb.Delay)
			}
		}
		return rb, found
	}
	agent = strings.ToLower(agent)
	if rb, ok := merge(func(a string) bool { return a != "*" && strings.Contains(agent, a) }); ok {
		return rb
	}
	rb, _ := merge(func(a string) bool { return a == "*" })
	return rb
}

// Allowed reports whether path may be fetched: the longest matching rule wins, an allow wins a
// tie, and a path no rule matches is allowed.
func (r Robots) Allowed(path string) bool {
	best, allow := -1, true
	for _, rule := range r.rules {
		if !robotsMatch(rule.pattern, path) {
			continue
		}
		n := len(rule.pattern)
		if n > best || (n == best && rule.allow) {
			best, allow = n, rule.allow
		}
	}
	return allow
}

// robotsMatch reports whether a robots.txt path pattern matches path.
func robotsMatch(pattern, path string) bool {
	anchored := strings.HasSuffix(pattern, "$")
	pattern = strings.TrimSuffix(pattern, "$")
	expr := "^" + strings.ReplaceAll(regexp.QuoteMeta(pattern), `\*`, ".*")
	if anchored {
		expr += "$"
	}
	re, err := regexp.Compile(expr)
	return err == nil && re.MatchString(path)
}

// Result is one row's verdict and how it was reached.
type Result struct {
	// Row is the row checked.
	Row battles.SourceRow
	// Verdict is confirmed, not found, or cannot check.
	Verdict Verdict
	// Reason says why the verdict is not confirmed, or is empty.
	Reason string
	// Text is what the read check found.
	Text string
	// Coord is what the coordinate check found.
	Coord string
	// Fresh reports that the row goes to a fresh reader.
	Fresh bool
}

// Checker checks rows against the pages it gets, the pinned map extract, and the published fits.
type Checker struct {
	// Get returns the page at an address.
	Get func(string) Page
	// OSM is the pinned offline extract map elements are read from, or nil.
	OSM *sheetfit.Extract
	// Fits holds each map's current published fit, keyed by map id.
	Fits map[string]*sheetfit.Fit
	// Bounds holds the bounds a sheet row is held to.
	Bounds sheetfit.Bounds
}

// Check gives every row one verdict. It reads every row once to fetch, then again to judge,
// so a site that refuses partway through counts against all of its rows.
func (c *Checker) Check(rows []battles.SourceRow) []Result {
	for _, r := range rows {
		c.checkRow(r)
	}
	out := make([]Result, 0, len(rows))
	for _, r := range rows {
		out = append(out, c.checkRow(r))
	}
	return out
}

// Check states.
const (
	stateOK     = "ok"
	stateMiss   = "miss"
	stateCannot = "cannot"
	stateNone   = "none"
)

// checkRow gives one row its verdict.
func (c *Checker) checkRow(r battles.SourceRow) Result {
	textState, text := c.checkText(r)
	coordState, coord := c.checkCoords(r)
	res := Result{Row: r, Text: text, Coord: coord}
	var misses, cannots []string
	add := func(state, msg string) {
		switch state {
		case stateMiss:
			misses = append(misses, msg)
		case stateCannot:
			cannots = append(cannots, msg)
		}
	}
	add(textState, "read: "+text)
	add(coordState, "coordinate: "+coord)
	switch {
	case len(misses) > 0:
		res.Verdict, res.Reason = NotFound, strings.Join(misses, "; ")
	case textState == stateCannot && !c.addressOpened(r):
		res.Verdict, res.Reason = CannotCheck, strings.Join(cannots, "; ")
	case len(cannots) > 0:
		res.Verdict, res.Reason = CannotCheck, strings.Join(cannots, "; ")
	default:
		res.Verdict = Confirmed
	}
	hasCoord := coordState != stateNone
	res.Fresh = res.Verdict == CannotCheck ||
		(r.Grade == "1" && r.Role == "position" && hasCoord && coordState != stateOK)
	return res
}

// address returns a row's address, or "".
func address(r battles.SourceRow) string {
	if r.Source.URL == nil {
		return ""
	}
	return strings.TrimSpace(*r.Source.URL)
}

// addressOpened reports that the row's own address opened.
func (c *Checker) addressOpened(r battles.SourceRow) bool {
	raw := address(r)
	if raw == "" {
		return false
	}
	if el, ok := osmElementFromURL(raw); ok {
		return c.OSM != nil && c.OSM.Has(el.Kind, el.ID)
	}
	return c.Get(raw).Opened()
}

// Kinds of source the read cannot be found in as page text.
var notPageText = []string{"sheet", "data set", "map object"}

// checkText looks for every part of the row's read in the text at its address. A sheet row's
// read is a bar label that the second read of the bars vouches for, so it has no text to check
// and the row's verdict rests on its recompute.
func (c *Checker) checkText(r battles.SourceRow) (string, string) {
	if r.Derive == "sheet" && r.Sheet != nil {
		return stateNone, "a bar label, vouched for by the second read"
	}
	raw := address(r)
	if raw == "" {
		return stateCannot, "no address"
	}
	if el, ok := osmElementFromURL(raw); ok {
		return c.checkRecord(r, el)
	}
	p := c.Get(raw)
	if !p.Opened() {
		return stateCannot, p.Problem()
	}
	if r.Grade == "3" {
		return stateCannot, "a grade 3 gap records a search, not a quote"
	}
	page := strings.ToLower(r.Source.Page)
	for _, k := range notPageText {
		if strings.Contains(page, k) {
			return stateCannot, "read from a " + k + ", not page text"
		}
	}
	ocr := false
	body := p.Body
	if ou, ok := ocrURL(raw); ok {
		op := c.Get(ou)
		if !op.Opened() {
			return stateCannot, "scan text: " + op.Problem()
		}
		body, ocr = op.Body, true
	}
	missing := MissingParts(r.Read, PageText(body))
	switch {
	case len(missing) == 0:
		return stateOK, "found"
	case ocr:
		return stateCannot, "not found in the scan's OCR text: " + clip(missing[0])
	case HoldsQuotes(r.Read):
		return stateCannot, "read mixes the reader's words with quotes; not found: " + clip(missing[0])
	}
	return stateMiss, "not found: " + clip(missing[0])
}

// checkRecord looks for every part of the read in the record of the map element at the row's
// address, by the same comparison as page text. The read must hold the element's own id.
func (c *Checker) checkRecord(r battles.SourceRow, el osmElement) (string, string) {
	if msg := c.elementProblem(el); msg != "" {
		return stateCannot, msg
	}
	record, err := c.OSM.Record(el.Kind, el.ID)
	if err != nil {
		return stateCannot, err.Error()
	}
	if !holdsElement(r.Read, el) {
		return stateMiss, fmt.Sprintf("the read does not hold its own element, %s %s", el.Kind, el.ID)
	}
	missing := MissingParts(r.Read, record)
	switch {
	case len(missing) == 0:
		return stateOK, "found in the element's record"
	case HoldsQuotes(r.Read):
		return stateCannot, "read mixes the reader's words with quotes; " +
			"not found in the element's record: " + clip(missing[0])
	}
	return stateMiss, "not found in the element's record: " + clip(missing[0])
}

// holdsElement reports that a read holds an element's own kind and id, as its record writes
// them, with no digit after the id.
func holdsElement(read string, el osmElement) bool {
	norm, want := Normalize(read), el.Kind+el.ID
	for i := 0; ; {
		j := strings.Index(norm[i:], want)
		if j < 0 {
			return false
		}
		end := i + j + len(want)
		if end == len(norm) || norm[end] < '0' || norm[end] > '9' {
			return true
		}
		i = end
	}
}

// clip shortens a part for a reason column.
func clip(s string) string {
	s = strings.Join(strings.Fields(s), " ")
	if r := []rune(s); len(r) > 80 {
		return string(r[:80]) + "..."
	}
	return s
}

// ocrNames holds the file name an Internet Archive item gives its scan, by item id, where the two
// differ.
var ocrNames = map[string]string{"zuluwar1879": "ZuluWar1879"}

// ocrURL returns the full text address of an Internet Archive item page, whose own page holds
// the scan and not its text.
func ocrURL(raw string) (string, bool) {
	u, err := url.Parse(raw)
	if err != nil || u.Host != "archive.org" {
		return "", false
	}
	parts := strings.Split(strings.Trim(u.Path, "/"), "/")
	if len(parts) < 2 || parts[0] != "details" || parts[1] == "" {
		return "", false
	}
	id := parts[1]
	name, ok := ocrNames[id]
	if !ok {
		name = id
	}
	return "https://archive.org/download/" + id + "/" + name + "_djvu.txt", true
}

// osmElement names an OpenStreetMap node or way.
type osmElement struct {
	// Kind is node or way.
	Kind string
	// ID is the element id.
	ID string
}

// osmURLPath matches an OpenStreetMap element page address.
var osmURLPath = regexp.MustCompile(`^/(node|way)/(\d+)/?$`)

// osmDerivation matches the element a coordinate derivation names.
var osmDerivation = regexp.MustCompile(`OpenStreetMap (?:locality )?(node|way) (\d+)`)

// osmElementFromURL reads the element an openstreetmap.org address names.
func osmElementFromURL(raw string) (osmElement, bool) {
	u, err := url.Parse(raw)
	if err != nil || !strings.HasSuffix(u.Host, "openstreetmap.org") {
		return osmElement{}, false
	}
	m := osmURLPath.FindStringSubmatch(u.Path)
	if m == nil {
		return osmElement{}, false
	}
	return osmElement{Kind: m[1], ID: m[2]}, true
}

// elementProblem says why an element cannot be read from the pinned extract, or is empty.
func (c *Checker) elementProblem(el osmElement) string {
	switch {
	case c.OSM == nil:
		return "no pinned map extract to read the element from"
	case !c.OSM.Has(el.Kind, el.ID):
		return fmt.Sprintf("%s %s is not in the pinned map extract", el.Kind, el.ID)
	}
	return ""
}

// related reports that a is b, a node of b, or a way that holds b, in the pinned extract.
func (c *Checker) related(a, b osmElement) bool {
	if a == b {
		return true
	}
	node, way := a, b
	if a.Kind == "way" {
		node, way = b, a
	}
	if node.Kind != "node" || way.Kind != "way" {
		return false
	}
	n, err1 := strconv.ParseInt(node.ID, 10, 64)
	w, err2 := strconv.ParseInt(way.ID, 10, 64)
	return err1 == nil && err2 == nil && slices.Contains(c.OSM.WaysAt(n), w)
}

// Coord is a latitude and a longitude.
type Coord struct {
	// Lat is the latitude.
	Lat float64
	// Lon is the longitude.
	Lon float64
}

// coordTarget is one coordinate a row gives and where it was read.
type coordTarget struct {
	// name says which coordinate it is.
	name string
	// at is the coordinate.
	at Coord
	// page is the address whose coordinate line holds it, for a page-line coordinate.
	page string
	// element is the map element it was read from, for a map-element coordinate.
	element *osmElement
	// address is the map element at the row's address, which the derivation's element must be,
	// lie on, or hold, or nil when the address is not a map element.
	address *osmElement
	// sheet is the row itself, for a coordinate computed from a map sheet's bar ends.
	sheet *battles.SourceRow
	// cannot says why the coordinate's derivation cannot be re-run, or is empty.
	cannot string
}

// targets lists the coordinates a row gives: its own and each of its points. A sheet row is
// always recomputed, so a sheet row with no point is caught.
func targets(r battles.SourceRow) []coordTarget {
	var out []coordTarget
	switch {
	case r.Derive == "sheet":
		out = append(out, coordTarget{name: "row", sheet: &r})
	case r.Lat != nil && r.Lon != nil:
		t := coordTarget{name: "row", at: Coord{*r.Lat, *r.Lon}}
		switch r.Derive {
		case "page-line":
			t.page = address(r)
			if t.page == "" {
				t.cannot = "page-line coordinate with no address"
			}
		case "map-element", "named-ground":
			if m := osmDerivation.FindStringSubmatch(r.LatLonDerivation); m != nil {
				t.element = &osmElement{Kind: m[1], ID: m[2]}
				if el, ok := osmElementFromURL(address(r)); ok {
					t.address = &el
				}
			} else {
				t.cannot = "the derivation names no OpenStreetMap node or way"
			}
		default:
			t.cannot = fmt.Sprintf("derive %q cannot be re-run", r.Derive)
		}
		out = append(out, t)
	}
	for _, p := range r.Points {
		t := coordTarget{name: "point " + p.Name, at: Coord{p.Lat, p.Lon}}
		if el, ok := osmElementFromURL(p.Source); ok {
			t.element = &el
		} else {
			t.page = p.Source
		}
		out = append(out, t)
	}
	return out
}

// checkCoords re-reads every coordinate the row gives and compares it within the tolerance.
func (c *Checker) checkCoords(r battles.SourceRow) (string, string) {
	ts := targets(r)
	if len(ts) == 0 {
		return stateNone, "none"
	}
	var misses, cannots []string
	for _, t := range ts {
		state, msg := c.checkCoord(t)
		switch state {
		case stateMiss:
			misses = append(misses, t.name+" "+msg)
		case stateCannot:
			cannots = append(cannots, t.name+" "+msg)
		}
	}
	switch {
	case len(misses) > 0:
		return stateMiss, strings.Join(misses, ", ")
	case len(cannots) > 0:
		return stateCannot, strings.Join(cannots, ", ")
	}
	return stateOK, "confirmed"
}

// checkCoord re-reads one coordinate.
func (c *Checker) checkCoord(t coordTarget) (string, string) {
	if t.cannot != "" {
		return stateCannot, t.cannot
	}
	if t.sheet != nil {
		return c.checkSheet(*t.sheet)
	}
	var found []Coord
	if t.element != nil {
		if msg := c.elementProblem(*t.element); msg != "" {
			return stateCannot, msg
		}
		if t.address != nil && c.elementProblem(*t.address) == "" && !c.related(*t.element, *t.address) {
			return stateMiss, fmt.Sprintf("the derivation names %s %s, which is not %s %s, a node of it, "+
				"or a way that holds it", t.element.Kind, t.element.ID, t.address.Kind, t.address.ID)
		}
		at, err := c.OSM.Coord(t.element.Kind, t.element.ID)
		if err != nil {
			return stateCannot, err.Error()
		}
		found = []Coord{{Lat: at.Lat, Lon: at.Lon}}
	} else {
		p := c.Get(t.page)
		if !p.Opened() {
			return stateCannot, p.Problem()
		}
		found = ParseCoordLines(PageText(p.Body))
		if len(found) == 0 {
			return stateCannot, "no coordinate line on the page"
		}
	}
	best := math.Inf(1)
	for _, f := range found {
		d := math.Max(math.Abs(f.Lat-t.at.Lat), math.Abs(f.Lon-t.at.Lon))
		if d <= coordTolerance+1e-12 {
			return stateOK, "confirmed"
		}
		best = math.Min(best, d)
	}
	return stateMiss, fmt.Sprintf("differs from the source by %.6f degrees", best)
}

// checkSheet recomputes a sheet row from its end pixels and its map's current fit, held to the
// checker's bounds: 1 m for the point and the frontage and 1 degree for the axis. A sheet row
// whose map has no published fit is a miss, since its coordinate cannot stand without one.
func (c *Checker) checkSheet(r battles.SourceRow) (string, string) {
	if r.Sheet == nil {
		return stateMiss, "derive sheet with no sheet block"
	}
	f, ok := c.Fits[r.Sheet.Map]
	if !ok {
		return stateMiss, fmt.Sprintf("no published fit for map %q", r.Sheet.Map)
	}
	if err := sheetfit.VerifyRow(r.SheetRow(), f, c.Bounds); err != nil {
		return stateMiss, strings.ReplaceAll(err.Error(), "\n", "; ")
	}
	return stateOK, "confirmed"
}

// Patterns for page text.
var (
	htmlDropped  = regexp.MustCompile(`(?is)<script\b.*?</script>|<style\b.*?</style>|<!--.*?-->`)
	htmlTag      = regexp.MustCompile(`(?s)<[^>]*>`)
	htmlMarker   = regexp.MustCompile(`(?i)<(!doctype|html|body|p|div)\b`)
	spacedDots   = regexp.MustCompile(`\.[ \t]+\.[ \t]+\.`)
	elision      = regexp.MustCompile(`\.{3,}`)
	openingQuote = regexp.MustCompile(`(^|[\s(\[:;,])["'“‘]`)
	coordLine    = regexp.MustCompile(`(\d{1,3})°\s*(\d{1,2})'\s*(\d{1,2}(?:\.\d+)?)"\s*([NS])` +
		`[\s,]*(\d{1,3})°\s*(\d{1,2})'\s*(\d{1,2}(?:\.\d+)?)"\s*([EW])`)
)

// PageText returns the readable text of a page: an HTML page without its scripts, styles,
// comments, and tags, with its entities decoded, or a plain text page as it is.
func PageText(body []byte) string {
	s := string(body)
	if htmlMarker.MatchString(s) {
		s = htmlDropped.ReplaceAllString(s, " ")
		s = htmlTag.ReplaceAllString(s, " ")
	}
	return html.UnescapeString(s)
}

// quoteFolds makes curly quotes, primes, and apostrophes straight and every dash a hyphen.
var quoteFolds = strings.NewReplacer(
	"‘", "'", "’", "'", "‚", "'", "‛", "'", "′", "'", "ʼ", "'", "`", "'", "´", "'",
	"“", `"`, "”", `"`, "„", `"`, "‟", `"`, "″", `"`,
	"‐", "-", "‑", "-", "‒", "-", "–", "-", "—", "-", "―", "-", "−", "-",
)

// Fold decodes HTML entities, makes quotes straight and dashes hyphens, and leaves whitespace.
func Fold(s string) string {
	return quoteFolds.Replace(html.UnescapeString(s))
}

// Normalize folds s and removes all whitespace, so line breaks, runs of spaces, and a word
// broken across two lines of a scan's text compare equal. Nothing else changes.
func Normalize(s string) string {
	s = Fold(s)
	return strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) {
			return -1
		}
		return r
	}, s)
}

// SplitElisions splits a read at its elisions: "...", "…", and ". . .". A run of four dots is a
// sentence's period and an elision, and splits the same way. Parts with no letter or digit are
// dropped.
func SplitElisions(read string) []string {
	s := strings.ReplaceAll(read, "…", "...")
	s = spacedDots.ReplaceAllString(s, "...")
	var out []string
	for _, p := range elision.Split(s, -1) {
		p = strings.TrimSpace(p)
		if strings.IndexFunc(p, func(r rune) bool { return unicode.IsLetter(r) || unicode.IsDigit(r) }) >= 0 {
			out = append(out, p)
		}
	}
	return out
}

// MissingParts returns the parts of read, split at its elisions, that are not in text.
func MissingParts(read, text string) []string {
	norm := Normalize(text)
	var missing []string
	for _, p := range SplitElisions(read) {
		if !strings.Contains(norm, Normalize(p)) {
			missing = append(missing, p)
		}
	}
	return missing
}

// HoldsQuotes reports that a read opens a quotation inside itself, which marks the reader's own
// words around quoted ones.
func HoldsQuotes(read string) bool {
	return openingQuote.MatchString(read)
}

// ParseCoordLines finds every degrees, minutes, and seconds coordinate in text and converts each
// to decimal degrees, south and west negative.
func ParseCoordLines(text string) []Coord {
	var out []Coord
	for _, m := range coordLine.FindAllStringSubmatch(Fold(text), -1) {
		lat := dms(m[1], m[2], m[3], m[4] == "S")
		lon := dms(m[5], m[6], m[7], m[8] == "W")
		out = append(out, Coord{lat, lon})
	}
	return out
}

// dms converts degrees, minutes, and seconds to decimal degrees.
func dms(d, m, s string, negative bool) float64 {
	dv, _ := strconv.ParseFloat(d, 64)
	mv, _ := strconv.ParseFloat(m, 64)
	sv, _ := strconv.ParseFloat(s, 64)
	v := dv + mv/60 + sv/3600
	if negative {
		return -v
	}
	return v
}

// tsvCell makes a value safe for one TSV cell.
func tsvCell(s string) string {
	return strings.Join(strings.Fields(s), " ")
}

// writeTSV writes one line a result under a header line.
func writeTSV(path string, results []Result) error {
	var buf bytes.Buffer
	buf.WriteString("id\tgrade\trole\tverdict\treason\tfresh_reader\ttext\tcoordinate\taddress\tclaim\n")
	for _, r := range results {
		fresh := "no"
		if r.Fresh {
			fresh = "yes"
		}
		cells := []string{r.Row.ID, string(r.Row.Grade), r.Row.Role, string(r.Verdict), r.Reason, fresh,
			r.Text, r.Coord, address(r.Row), r.Row.Read}
		for i, c := range cells {
			cells[i] = tsvCell(c)
		}
		buf.WriteString(strings.Join(cells, "\t") + "\n")
	}
	if err := os.WriteFile(path, buf.Bytes(), 0o644); err != nil {
		return fmt.Errorf("write tsv: %w", err)
	}
	return nil
}
