package main

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"

	"github.com/dcadolph/battlesight/internal/battles"
	"github.com/dcadolph/battlesight/internal/sheetfit"
)

// readFixture returns a testdata file's bytes.
func readFixture(t *testing.T, name string) []byte {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("testdata", name))
	if err != nil {
		t.Fatalf("read fixture: %v", err)
	}
	return b
}

// TestMissingParts checks the matcher finds quotes through the allowed normalization and
// misses a changed word.
func TestMissingParts(t *testing.T) {
	t.Parallel()
	page := PageText(readFixture(t, "page.html"))
	scan := string(readFixture(t, "scan.txt"))
	tests := []struct {
		WantMissing []string
		Read        string
		Text        string
	}{{ // Test 0: A quote with curly apostrophes and an em dash matches straight ones and a hyphen.
		Read: "Was attacked by Archer's and Davis's Brigades - which were repulsed.", Text: page,
	}, { // Test 1: A quote split at an elision finds both parts.
		Read: "July 1. Arrived at 10 A. M. ... which were repulsed.", Text: page,
	}, { // Test 2: A quote that runs across a line break matches.
		Read: "relieving the Cavalry. Was attacked by Archer’s", Text: page,
	}, { // Test 3: One word changed is missing.
		Read: "July 1. Arrived at 11 A. M. ... which were repulsed.", Text: page,
		WantMissing: []string{"July 1. Arrived at 11 A. M."},
	}, { // Test 4: Script, style, and comment text is not page text.
		Read: "July 9. Not on the tablet.", Text: page, WantMissing: []string{"July 9. Not on the tablet."},
	}, { // Test 5: A comment is not page text.
		Read: "July 4. A comment", Text: page, WantMissing: []string{"July 4. A comment"},
	}, { // Test 6: A word a scan breaks across two lines matches.
		Read: "dragged back a few hundred yards to a position more secure", Text: scan,
	}, { // Test 7: A spaced elision splits the read.
		Read: "The First Brigade held its own . . . better sheltered.", Text: scan,
	}, { // Test 8: A changed word in a scan is missing.
		Read: "The First Brigade held its own for more than three hours", Text: scan,
		WantMissing: []string{"The First Brigade held its own for more than three hours"},
	}, { // Test 9: Case is not folded.
		Read: "the first brigade held its own", Text: scan, WantMissing: []string{"the first brigade held its own"},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			got := MissingParts(test.Read, test.Text)
			if diff := cmp.Diff(test.WantMissing, got, cmpopts.EquateEmpty()); diff != "" {
				t.Errorf("missing mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestSplitElisions checks a read splits at each kind of elision and drops empty parts.
func TestSplitElisions(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantParts []string
		In        string
	}{{ // Test 0: No elision.
		In: "One whole quote.", WantParts: []string{"One whole quote."},
	}, { // Test 1: Three dots, an ellipsis character, and spaced dots.
		In: "a ... b … c . . . d", WantParts: []string{"a", "b", "c", "d"},
	}, { // Test 2: A leading elision and four dots leave no empty part.
		In: "... a.... b", WantParts: []string{"a", "b"},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			if diff := cmp.Diff(test.WantParts, SplitElisions(test.In)); diff != "" {
				t.Errorf("parts mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestHoldsQuotes checks a read that opens a quotation is told from a plain quote.
func TestHoldsQuotes(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantResult bool
		In         string
	}{{ // Test 0: A plain quote with apostrophes.
		In: "Archer’s and Reynolds' men", WantResult: false,
	}, { // Test 1: A label and a single-quoted span.
		In: "Page location: 'on the north side'", WantResult: true,
	}, { // Test 2: A curly double-quoted span.
		In: "the famed “Iron Brigade”", WantResult: true,
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			if diff := cmp.Diff(test.WantResult, HoldsQuotes(test.In)); diff != "" {
				t.Errorf("result mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestParseCoordLines checks degrees, minutes, and seconds lines convert, with entities and
// curly marks.
func TestParseCoordLines(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantCoords []Coord
		In         string
	}{{ // Test 0: Both lines of the fixture page.
		In: PageText(readFixture(t, "page.html")),
		WantCoords: []Coord{
			{39 + 50.0/60 + 12.3/3600, -(77 + 14.0/60 + 52.0/3600)},
			{39 + 50.0/60 + 20.0/3600, -(77 + 15.0/60)},
		},
	}, { // Test 1: South and east.
		In: `(33°52'10"S 151°12'30"E)`, WantCoords: []Coord{{-(33 + 52.0/60 + 10.0/3600), 151 + 12.0/60 + 30.0/3600}},
	}, { // Test 2: No coordinate line.
		In: "No place given.",
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			got := ParseCoordLines(test.In)
			if diff := cmp.Diff(test.WantCoords, got, cmpopts.EquateEmpty(), cmpopts.EquateApprox(0, 1e-9)); diff != "" {
				t.Errorf("coords mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// TestElementCoord checks a node's point and a way's box center come from the pinned extract,
// and that an element the extract lacks, or no extract at all, cannot be checked.
func TestElementCoord(t *testing.T) {
	t.Parallel()
	x, err := sheetfit.ParseExtract(readFixture(t, "osm.json"))
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		WantState string
		NoExtract bool
		At        Coord
		Element   osmElement
	}{{ // Test 0: A node.
		WantState: stateOK, Element: osmElement{Kind: "node", ID: "7449851196"}, At: Coord{39.7996571, -77.2479381},
	}, { // Test 1: A way's centroid is the center of the box around its own nodes.
		WantState: stateOK, Element: osmElement{Kind: "way", ID: "711547748"},
		At: Coord{(39.8319624 + 39.8322891) / 2, (-77.2445188 + -77.2442398) / 2},
	}, { // Test 2: A node 0.001 degrees off is not found.
		WantState: stateMiss, Element: osmElement{Kind: "node", ID: "7449851196"}, At: Coord{39.8006571, -77.2479381},
	}, { // Test 3: A node that is not in the extract cannot be checked.
		WantState: stateCannot, Element: osmElement{Kind: "node", ID: "5"}, At: Coord{39.8, -77.2},
	}, { // Test 4: With no extract nothing is fetched and the element cannot be checked.
		WantState: stateCannot, NoExtract: true, Element: osmElement{Kind: "node", ID: "7449851196"},
		At: Coord{39.7996571, -77.2479381},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			c := &Checker{OSM: x, Get: func(raw string) Page {
				t.Errorf("fetched %s", raw)
				return Page{}
			}}
			if test.NoExtract {
				c.OSM = nil
			}
			el := test.Element
			got, msg := c.checkCoord(coordTarget{name: "row", at: test.At, element: &el})
			if got != test.WantState {
				t.Errorf("state: want %s, got %s (%s)", test.WantState, got, msg)
			}
		})
	}
}

// TestRobots checks group choice, longest-match precedence, anchors, wildcards, and delays.
func TestRobots(t *testing.T) {
	t.Parallel()
	osm := ParseRobots(string(readFixture(t, "robots-osm.txt")), agentToken)
	delay := ParseRobots(string(readFixture(t, "robots-delay.txt")), agentToken)
	star := ParseRobots(string(readFixture(t, "robots-delay.txt")), "somebot")
	tests := []struct {
		WantAllowed bool
		Robots      Robots
		Path        string
	}{{ // Test 0: The OpenStreetMap API is forbidden.
		Robots: osm, Path: "/api/0.6/node/1.json", WantAllowed: false,
	}, { // Test 1: A wildcard rule forbids a query.
		Robots: osm, Path: "/map?lat=39", WantAllowed: false,
	}, { // Test 2: A path no rule names is allowed.
		Robots: osm, Path: "/about", WantAllowed: true,
	}, { // Test 3: The group naming this program applies, not the * group.
		Robots: delay, Path: "/wp-admin/", WantAllowed: true,
	}, { // Test 4: Its own disallow applies.
		Robots: delay, Path: "/private/page", WantAllowed: false,
	}, { // Test 5: An anchored allow beats a shorter disallow.
		Robots: delay, Path: "/private/open", WantAllowed: true,
	}, { // Test 6: The anchor stops the allow from matching a longer path.
		Robots: delay, Path: "/private/open/more", WantAllowed: false,
	}, { // Test 7: Another agent reads the * group.
		Robots: star, Path: "/wp-admin/x", WantAllowed: false,
	}, { // Test 8: The longer allow wins in the * group.
		Robots: star, Path: "/wp-admin/admin-ajax.php", WantAllowed: true,
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			if diff := cmp.Diff(test.WantAllowed, test.Robots.Allowed(test.Path)); diff != "" {
				t.Errorf("allowed mismatch (-want +got):\n%s", diff)
			}
		})
	}
	if delay.Delay != 4*time.Second || star.Delay != 10*time.Second {
		t.Errorf("delays: want 4s and 10s, got %v and %v", delay.Delay, star.Delay)
	}
}

// TestAddresses checks the scan text address and the map element read from an address.
func TestAddresses(t *testing.T) {
	t.Parallel()
	tests := []struct {
		WantOCR     string
		WantElement osmElement
		In          string
	}{{ // Test 0: An Internet Archive page address gives the item's full text.
		In:      "https://archive.org/details/warofrebellion012701rootrich/page/934/mode/1up",
		WantOCR: "https://archive.org/download/warofrebellion012701rootrich/warofrebellion012701rootrich_djvu.txt",
	}, { // Test 1: A way address.
		In: "https://www.openstreetmap.org/way/711547748", WantElement: osmElement{Kind: "way", ID: "711547748"},
	}, { // Test 2: A node address.
		In: "https://www.openstreetmap.org/node/5689244632", WantElement: osmElement{Kind: "node", ID: "5689244632"},
	}, { // Test 3: Another address is neither.
		In: "https://gettysburg.stonesentinels.com/other-monuments/first-shot-at-gettysburg/",
	}, { // Test 4: An item whose files spell its name in other letters.
		In:      "https://archive.org/details/zuluwar1879",
		WantOCR: "https://archive.org/download/zuluwar1879/ZuluWar1879_djvu.txt",
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			ocr, _ := ocrURL(test.In)
			el, _ := osmElementFromURL(test.In)
			if diff := cmp.Diff(test.WantOCR, ocr); diff != "" {
				t.Errorf("ocr mismatch (-want +got):\n%s", diff)
			}
			if diff := cmp.Diff(test.WantElement, el); diff != "" {
				t.Errorf("element mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

// testFetcher returns a fetcher on a local test server that never sleeps, and the server's
// hit counter by path.
func testFetcher(t *testing.T, dir string, handler http.HandlerFunc) (*Fetcher, *httptest.Server) {
	t.Helper()
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)
	f := NewFetcher(dir, &strings.Builder{})
	f.Client.Transport = &countingTransport{base: srv.Client().Transport}
	f.counter = f.Client.Transport.(*countingTransport)
	f.Sleep = func(time.Duration) {}
	return f, srv
}

// TestFetcherCache checks a second run on the same cache makes no request and reads the same
// pages, that robots.txt keeps a forbidden page unfetched, that the user agent is sent, and
// that the site gap is waited out.
func TestFetcherCache(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	hits := map[string]int{}
	var agents []string
	handler := func(w http.ResponseWriter, r *http.Request) {
		hits[r.URL.Path]++
		agents = append(agents, r.UserAgent())
		switch r.URL.Path {
		case "/robots.txt":
			_, _ = w.Write([]byte("User-agent: *\nCrawl-delay: 5\nDisallow: /secret/\n"))
		case "/page":
			_, _ = w.Write([]byte("<html><body>Page text.</body></html>"))
		default:
			http.NotFound(w, r)
		}
	}
	first, srv := testFetcher(t, dir, handler)
	var slept []time.Duration
	first.Sleep = func(d time.Duration) { slept = append(slept, d) }
	// Test 0: The first run fetches robots.txt and each allowed page once.
	pageA := first.Get(srv.URL + "/page")
	missA := first.Get(srv.URL + "/missing")
	secret := first.Get(srv.URL + "/secret/x")
	spaced := first.Get(srv.URL + "/page, 2")
	if first.Requests() != 4 {
		t.Errorf("first run: want 3 requests, got %d (%v)", first.Requests(), hits)
	}
	if !pageA.Opened() || missA.Opened() || missA.Status != http.StatusNotFound {
		t.Errorf("first run: page %+v, missing %+v", pageA, missA)
	}
	// Test 1: The forbidden page is not fetched.
	if !secret.Robots || hits["/secret/x"] != 0 {
		t.Errorf("forbidden page: want robots and no hit, got %+v and %d hits", secret, hits["/secret/x"])
	}
	// Test 2: Every request carries the user agent.
	for _, a := range agents {
		if a != userAgent {
			t.Errorf("user agent: want %q, got %q", userAgent, a)
		}
	}
	// Test 3: The crawl delay is longer than the gap, so it is waited out between requests.
	for _, d := range slept {
		if d <= siteGap || d > 5*time.Second {
			t.Errorf("wait: want over %v and at most 5s, got %v", siteGap, d)
		}
	}
	if len(slept) != 3 {
		t.Errorf("waits: want 3, got %d", len(slept))
	}
	// Test 4: A second run on the same cache makes no request and reads the same pages.
	second, _ := testFetcher(t, dir, handler)
	pageB := second.Get(srv.URL + "/page")
	missB := second.Get(srv.URL + "/missing")
	secretB := second.Get(srv.URL + "/secret/x")
	spacedB := second.Get(srv.URL + "/page, 2")
	if second.Requests() != 0 {
		t.Errorf("second run: want 0 requests, got %d", second.Requests())
	}
	if diff := cmp.Diff(pageA, pageB); diff != "" {
		t.Errorf("cached page mismatch (-first +second):\n%s", diff)
	}
	// Test 5: An address with a space is cached under the address as written.
	if spaced.Status != http.StatusNotFound || spacedB.Status != http.StatusNotFound {
		t.Errorf("spaced address: first %+v, second %+v", spaced, spacedB)
	}
	if missB.Status != http.StatusNotFound || !secretB.Robots {
		t.Errorf("second run: missing %+v, forbidden %+v", missB, secretB)
	}
}

// TestFetcherRefusal checks a site that answers 403 is not asked again and every page from it
// reads as refused, the pages fetched before included.
func TestFetcherRefusal(t *testing.T) {
	t.Parallel()
	hits := 0
	f, srv := testFetcher(t, t.TempDir(), func(w http.ResponseWriter, r *http.Request) {
		hits++
		if r.URL.Path == "/blocked" {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		_, _ = w.Write([]byte("ok"))
	})
	before := f.Get(srv.URL + "/a")
	refused := f.Get(srv.URL + "/blocked")
	after := f.Get(srv.URL + "/b")
	again := f.Get(srv.URL + "/a")
	if !before.Opened() {
		t.Errorf("before: want opened, got %+v", before)
	}
	for name, p := range map[string]Page{"refused": refused, "after": after, "again": again} {
		if p.Refused != http.StatusForbidden || p.Opened() {
			t.Errorf("%s: want refused 403, got %+v", name, p)
		}
	}
	if hits != 3 {
		t.Errorf("hits: want robots, a, and blocked, got %d", hits)
	}
}

// TestFetcherUnreachable checks a site whose robots.txt answers 500 is not asked for the page,
// and the page says why it did not open.
func TestFetcherUnreachable(t *testing.T) {
	t.Parallel()
	hits := 0
	f, srv := testFetcher(t, t.TempDir(), func(w http.ResponseWriter, r *http.Request) {
		hits++
		w.WriteHeader(http.StatusInternalServerError)
	})
	p := f.Get(srv.URL + "/page")
	if p.Opened() || !strings.Contains(p.Problem(), "robots.txt did not open: status 500") {
		t.Errorf("page: want robots.txt did not open, got %q", p.Problem())
	}
	if hits != 1 {
		t.Errorf("hits: want robots.txt only, got %d", hits)
	}
}

// fakeGet returns a page getter over fixed pages. An address it does not hold did not open.
func fakeGet(pages map[string]Page) func(string) Page {
	return func(raw string) Page {
		if p, ok := pages[raw]; ok {
			p.URL = raw
			return p
		}
		return Page{URL: raw, Err: errors.New("dial tcp: no such host").Error()}
	}
}

// TestCheckRow checks each verdict and when a row goes to a fresh reader.
func TestCheckRow(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	const (
		monument = "https://monuments.test/tablet/"
		scanPage = "https://archive.org/details/testscan/page/12/mode/1up"
		scanText = "https://archive.org/download/testscan/testscan_djvu.txt"
	)
	html := readFixture(t, "page.html")
	x, err := sheetfit.ParseExtract(readFixture(t, "osm.json"))
	if err != nil {
		t.Fatal(err)
	}
	ok := func(b []byte) Page { return Page{Status: http.StatusOK, Body: b} }
	pages := map[string]Page{
		monument:                    ok(html),
		scanPage:                    ok([]byte("<html><body>Scan viewer</body></html>")),
		scanText:                    ok(readFixture(t, "scan.txt")),
		"https://refused.test/page": {Refused: http.StatusTooManyRequests},
	}
	lat, lon := 39+50.0/60+12.3/3600, -(77 + 14.0/60 + 52.0/3600)
	tablet := func() battles.SourceRow {
		return battles.SourceRow{
			ID: "u-tablet", Grade: "1", Role: "position", Lat: &lat, Lon: &lon, Derive: "page-line",
			Source: battles.RowSource{Page: "web page", URL: ptr(monument)},
			Read:   "July 1. Arrived at 10 A. M. ... which were repulsed.",
		}
	}
	tests := []struct {
		WantVerdict Verdict
		WantFresh   bool
		Change      func(r *battles.SourceRow)
	}{{ // Test 0: The quote and the coordinate line both agree.
		WantVerdict: Confirmed, Change: func(*battles.SourceRow) {},
	}, { // Test 1: One word changed in the read is not found.
		WantVerdict: NotFound, Change: func(r *battles.SourceRow) { r.Read = strings.Replace(r.Read, "10 A", "11 A", 1) },
	}, { // Test 2: A latitude moved by 0.001 fails.
		WantVerdict: NotFound, WantFresh: true, Change: func(r *battles.SourceRow) { r.Lat = ptr(lat + 0.001) },
	}, { // Test 3: A latitude moved by 0.00009 stays inside the tolerance.
		WantVerdict: Confirmed, Change: func(r *battles.SourceRow) { r.Lat = ptr(lat + 0.00009) },
	}, { // Test 4: An address that does not open cannot be checked, never confirmed.
		WantVerdict: CannotCheck, WantFresh: true,
		Change: func(r *battles.SourceRow) { r.Source.URL = ptr("https://gone.test/page") },
	}, { // Test 5: A row with no address cannot be checked.
		WantVerdict: CannotCheck, WantFresh: true, Change: func(r *battles.SourceRow) { r.Source.URL = nil },
	}, { // Test 6: A site that refused cannot be checked.
		WantVerdict: CannotCheck, WantFresh: true,
		Change: func(r *battles.SourceRow) { r.Source.URL = ptr("https://refused.test/page") },
	}, { // Test 7: A map-element coordinate whose element the pinned extract lacks cannot be checked.
		WantVerdict: CannotCheck, WantFresh: true, Change: func(r *battles.SourceRow) {
			r.Derive, r.LatLonDerivation = "map-element", "OpenStreetMap node 5 position as mapped."
		},
	}, { // Test 8: A derivation that names no element cannot be re-run.
		WantVerdict: CannotCheck, WantFresh: true, Change: func(r *battles.SourceRow) {
			r.Derive, r.LatLonDerivation = "map-element", "OpenStreetMap node coordinate."
		},
	}, { // Test 9: A grade 2 position whose coordinate cannot be checked goes to a reader as cannot check.
		WantVerdict: CannotCheck, WantFresh: true, Change: func(r *battles.SourceRow) {
			r.Grade, r.Derive, r.LatLonDerivation = "2", "survey-layer", ""
		},
	}, { // Test 10: A row with no coordinate is confirmed by its quote.
		WantVerdict: Confirmed, Change: func(r *battles.SourceRow) { r.Lat, r.Lon = nil, nil },
	}, { // Test 11: A quote found in a scan's text is confirmed.
		WantVerdict: Confirmed, Change: func(r *battles.SourceRow) {
			r.Lat, r.Lon, r.Source.URL = nil, nil, ptr(scanPage)
			r.Read = "The First Brigade held its own ... a position more secure"
		},
	}, { // Test 12: A quote missing from a scan's text cannot be checked, since the scan may hold it.
		WantVerdict: CannotCheck, WantFresh: true, Change: func(r *battles.SourceRow) {
			r.Lat, r.Lon, r.Source.URL = nil, nil, ptr(scanPage)
			r.Read = "The First Brigade held its own for three hours"
		},
	}, { // Test 13: A read that mixes the reader's words with quotes, not found, cannot be checked.
		WantVerdict: CannotCheck, WantFresh: true, Change: func(r *battles.SourceRow) {
			r.Lat, r.Lon, r.Read = nil, nil, "Tablet text: 'formed across Chambersburg Pike' near the road"
		},
	}, { // Test 14: A sheet read cannot be checked as page text.
		WantVerdict: CannotCheck, WantFresh: true,
		Change: func(r *battles.SourceRow) { r.Lat, r.Lon, r.Source.Page = nil, nil, "sheet 1 of 3" },
	}, { // Test 15: A grade 3 gap cannot be checked.
		WantVerdict: CannotCheck, WantFresh: true,
		Change: func(r *battles.SourceRow) { r.Lat, r.Lon, r.Grade = nil, nil, "3" },
	}, { // Test 16: A map element address the pinned extract lacks cannot be checked.
		WantVerdict: CannotCheck, WantFresh: true, Change: func(r *battles.SourceRow) {
			r.Source.URL, r.Derive = ptr("https://www.openstreetmap.org/node/5"), "map-element"
			r.LatLonDerivation, r.Read = "OpenStreetMap node 5", "node 5"
		},
	}, { // Test 17: A map-element coordinate that matches the pinned extract is confirmed.
		WantVerdict: Confirmed, Change: func(r *battles.SourceRow) {
			r.Derive, r.LatLonDerivation = "map-element", "OpenStreetMap node 7449851196 position as mapped."
			r.Lat, r.Lon = ptr(39.7996571), ptr(-77.2479381)
		},
	}, { // Test 18: A map-element coordinate that differs from the pinned extract is not found.
		WantVerdict: NotFound, WantFresh: true, Change: func(r *battles.SourceRow) {
			r.Derive, r.LatLonDerivation = "map-element", "OpenStreetMap node 7449851196 position as mapped."
		},
	}, { // Test 19: A map-element coordinate at an untagged way node, a crossing or a corner, is confirmed.
		WantVerdict: Confirmed, Change: func(r *battles.SourceRow) {
			r.Derive, r.LatLonDerivation = "map-element", "OpenStreetMap node 3 as mapped, shared by way 711547748."
			r.Lat, r.Lon = ptr(39.832), ptr(-77.2444)
		},
	}, { // Test 20: A point read from a page coordinate line is checked.
		WantVerdict: Confirmed, Change: func(r *battles.SourceRow) {
			r.Points = []battles.RowPoint{{Name: "second", Lat: 39 + 50.0/60 + 20.0/3600, Lon: -77.25, Source: monument}}
		},
	}, { // Test 21: A point that differs fails the row.
		WantVerdict: NotFound, WantFresh: true, Change: func(r *battles.SourceRow) {
			r.Points = []battles.RowPoint{{Name: "second", Lat: 39.9, Lon: -77.25, Source: monument}}
		},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			r := tablet()
			test.Change(&r)
			c := &Checker{Get: fakeGet(pages), OSM: x}
			got := c.Check([]battles.SourceRow{r})[0]
			if diff := cmp.Diff(test.WantVerdict, got.Verdict); diff != "" {
				t.Errorf("verdict mismatch (-want +got):\n%s\nreason: %s", diff, got.Reason)
			}
			if diff := cmp.Diff(test.WantFresh, got.Fresh); diff != "" {
				t.Errorf("fresh mismatch (-want +got):\n%s\nreason: %s", diff, got.Reason)
			}
			if got.Verdict != Confirmed && got.Reason == "" {
				t.Errorf("reason: want one for %s", got.Verdict)
			}
		})
	}
}

// TestCheckSheetRow checks a sheet row is recomputed through its map's fit offline and held to
// 1 m, and that a sheet row with no fit cannot be checked.
func TestCheckSheetRow(t *testing.T) {
	t.Parallel()
	const dir = "../../internal/sheetfit/testdata"
	fits, err := sheetfit.LoadFits(dir)
	if err != nil {
		t.Fatal(err)
	}
	draft, err := battles.ReadRowsDraft(filepath.Join(dir, "rows.json"))
	if err != nil {
		t.Fatal(err)
	}
	rows, _, err := battles.RewriteSheetRows(draft, fits, sheetfit.DefaultBounds())
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		WantState string
		WantMsg   string
		NoFits    bool
		Change    func(r *battles.SourceRow)
	}{{ // Test 0: The rewritten row is confirmed.
		WantState: stateOK, Change: func(*battles.SourceRow) {},
	}, { // Test 1: A row moved 2 m is not found.
		WantState: stateMiss, WantMsg: "point lies 2.00 m",
		Change: func(r *battles.SourceRow) { r.Lat = ptr(*r.Lat + 2/111132.0) },
	}, { // Test 2: A row moved 0.5 m is confirmed, inside 1 m and well inside 0.0001 degrees.
		WantState: stateOK, Change: func(r *battles.SourceRow) { r.Lat = ptr(*r.Lat + 0.5/111132.0) },
	}, { // Test 3: A stale fit id is not found.
		WantState: stateMiss, WantMsg: "is stale", Change: func(r *battles.SourceRow) { r.Sheet.Fit = "old" },
	}, { // Test 4: With no fit for its map the row is not found.
		WantState: stateMiss, WantMsg: "no published fit", NoFits: true, Change: func(*battles.SourceRow) {},
	}, { // Test 5: A sheet row with no point is recomputed and not found.
		WantState: stateMiss, WantMsg: "no point", Change: func(r *battles.SourceRow) { r.Lat, r.Lon = nil, nil },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			r := rows[0]
			sheet := *r.Sheet
			r.Sheet = &sheet
			test.Change(&r)
			c := &Checker{Fits: fits, Bounds: sheetfit.DefaultBounds()}
			if test.NoFits {
				c.Fits = nil
			}
			state, msg := c.checkCoords(r)
			if state != test.WantState || !strings.Contains(msg, test.WantMsg) {
				t.Errorf("want %s holding %q, got %s: %s", test.WantState, test.WantMsg, state, msg)
			}
		})
	}
}

// TestCheckSheetVerdict checks a sheet row's verdict through Check: its read is a bar label that
// the second read vouches for, so the verdict rests on the recompute.
func TestCheckSheetVerdict(t *testing.T) {
	t.Parallel()
	const dir = "../../internal/sheetfit/testdata"
	fits, err := sheetfit.LoadFits(dir)
	if err != nil {
		t.Fatal(err)
	}
	draft, err := battles.ReadRowsDraft(filepath.Join(dir, "rows.json"))
	if err != nil {
		t.Fatal(err)
	}
	rows, _, err := battles.RewriteSheetRows(draft, fits, sheetfit.DefaultBounds())
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		WantVerdict Verdict
		WantFresh   bool
		NoFits      bool
		Change      func(r *battles.SourceRow)
	}{{ // Test 0: The rewritten row is confirmed.
		WantVerdict: Confirmed, Change: func(*battles.SourceRow) {},
	}, { // Test 1: A row moved 2 m is not found.
		WantVerdict: NotFound, WantFresh: true, Change: func(r *battles.SourceRow) { r.Lat = ptr(*r.Lat + 2/111132.0) },
	}, { // Test 2: A row with no point is not found.
		WantVerdict: NotFound, WantFresh: true, Change: func(r *battles.SourceRow) { r.Lat, r.Lon = nil, nil },
	}, { // Test 3: A row whose map has no fit is not found.
		WantVerdict: NotFound, WantFresh: true, NoFits: true, Change: func(*battles.SourceRow) {},
	}, { // Test 4: A row that names an address that does not open still rests on the recompute.
		WantVerdict: Confirmed, Change: func(r *battles.SourceRow) { r.Source.URL = ptr("https://gone.test/sheet") },
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			r := rows[0]
			sheet := *r.Sheet
			r.Sheet = &sheet
			r.Grade, r.Role = "1", "position"
			test.Change(&r)
			c := &Checker{Get: fakeGet(nil), Fits: fits, Bounds: sheetfit.DefaultBounds()}
			if test.NoFits {
				c.Fits = nil
			}
			got := c.Check([]battles.SourceRow{r})[0]
			if diff := cmp.Diff(test.WantVerdict, got.Verdict); diff != "" {
				t.Errorf("verdict mismatch (-want +got):\n%s\nreason: %s", diff, got.Reason)
			}
			if diff := cmp.Diff(test.WantFresh, got.Fresh); diff != "" {
				t.Errorf("fresh mismatch (-want +got):\n%s\nreason: %s", diff, got.Reason)
			}
		})
	}
}

// TestCheckElementRecord checks a row whose address is a map element through Check: its read
// is looked for in the element's record in the pinned extract, it must hold the element's own
// id, and its derivation must name the element, a node of it, or a way that holds it.
func TestCheckElementRecord(t *testing.T) { //nolint:funlen // Test function.
	t.Parallel()
	const (
		crossing = "https://www.openstreetmap.org/node/3"
		museum   = "https://www.openstreetmap.org/way/711547748"
		quoted   = "node 3 ... way 711547748 ... name=Seminary Ridge Museum ... way 1108431201 ... " +
			"name=Mummasburg Road"
	)
	x, err := sheetfit.ParseExtract(readFixture(t, "osm.json"))
	if err != nil {
		t.Fatal(err)
	}
	row := func() battles.SourceRow {
		return battles.SourceRow{
			ID: "f-crossing", Grade: "1", Role: "ground", Lat: ptr(39.832), Lon: ptr(-77.2444),
			Derive: "map-element", LatLonDerivation: "OpenStreetMap node 3 as mapped.",
			Source: battles.RowSource{Page: "map object", URL: ptr(crossing)}, Read: quoted,
		}
	}
	tests := []struct {
		WantVerdict Verdict
		WantReason  string
		NoExtract   bool
		Change      func(r *battles.SourceRow)
	}{{ // Test 0: A read quoting its record is confirmed.
		WantVerdict: Confirmed, Change: func(*battles.SourceRow) {},
	}, { // Test 1: One wrong tag value is not found.
		WantVerdict: NotFound, WantReason: "not found in the element's record: name=Mummasburg Pike",
		Change: func(r *battles.SourceRow) { r.Read = strings.Replace(r.Read, "Road", "Pike", 1) },
	}, { // Test 2: A read with a tablet quote in it is not confirmed.
		WantVerdict: CannotCheck, WantReason: "read mixes the reader's words with quotes",
		Change: func(r *battles.SourceRow) {
			r.Read += ". Devin (row u-devin-report): 'with my right resting on the road to Mummasburg'"
		},
	}, { // Test 3: A read that leaves out its own element id is not found.
		WantVerdict: NotFound, WantReason: "the read does not hold its own element, node 3",
		Change: func(r *battles.SourceRow) { r.Read = strings.TrimPrefix(r.Read, "node 3 ... ") },
	}, { // Test 4: A derivation naming an unrelated node is not found, though its point matches.
		WantVerdict: NotFound, WantReason: "the derivation names node 7449851196, which is not node 3",
		Change: func(r *battles.SourceRow) {
			r.LatLonDerivation = "OpenStreetMap node 7449851196 position as mapped."
			r.Lat, r.Lon = ptr(39.7996571), ptr(-77.2479381)
		},
	}, { // Test 5: A way's record holds its tags, and a derivation naming a node of the way passes.
		WantVerdict: Confirmed, Change: func(r *battles.SourceRow) {
			r.Source.URL = ptr(museum)
			r.Read = "way 711547748 ... building=yes ... name=Seminary Ridge Museum"
		},
	}, { // Test 6: A way's record does not hold the ways that cross its nodes.
		WantVerdict: NotFound, WantReason: "not found in the element's record: way 1108431201",
		Change: func(r *battles.SourceRow) {
			r.Source.URL, r.Read = ptr(museum), "way 711547748 ... way 1108431201"
		},
	}, { // Test 7: A way's derivation naming a node no way of it holds is not found.
		WantVerdict: NotFound, WantReason: "which is not way 711547748",
		Change: func(r *battles.SourceRow) {
			r.Source.URL, r.Read = ptr(museum), "way 711547748 ... name=Seminary Ridge Museum"
			r.LatLonDerivation, r.Lat, r.Lon = "OpenStreetMap node 6 as mapped.", ptr(39.8326), ptr(-77.2452)
		},
	}, { // Test 8: An id that only begins the element's own is not its id.
		WantVerdict: NotFound, WantReason: "the read does not hold its own element, node 3",
		Change: func(r *battles.SourceRow) { r.Read = strings.Replace(r.Read, "node 3", "node 31", 1) },
	}, { // Test 9: With no extract the row cannot be checked.
		WantVerdict: CannotCheck, WantReason: "no pinned map extract", NoExtract: true,
		Change: func(*battles.SourceRow) {},
	}, { // Test 10: An element the extract lacks cannot be checked.
		WantVerdict: CannotCheck, WantReason: "node 5 is not in the pinned map extract",
		Change: func(r *battles.SourceRow) {
			r.Source.URL, r.Read = ptr("https://www.openstreetmap.org/node/5"), "node 5"
			r.LatLonDerivation = "OpenStreetMap node 5 as mapped."
		},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			r := row()
			test.Change(&r)
			c := &Checker{Get: func(raw string) Page {
				t.Errorf("fetched %s", raw)
				return Page{URL: raw, Err: "no fetch in this test"}
			}, OSM: x}
			if test.NoExtract {
				c.OSM = nil
			}
			got := c.Check([]battles.SourceRow{r})[0]
			if diff := cmp.Diff(test.WantVerdict, got.Verdict); diff != "" {
				t.Errorf("verdict mismatch (-want +got):\n%s\nreason: %s", diff, got.Reason)
			}
			if !strings.Contains(got.Reason, test.WantReason) {
				t.Errorf("reason: want it to hold %q, got %q", test.WantReason, got.Reason)
			}
		})
	}
}

// TestFitsDir checks fits default to the maps folder beside the rows file.
func TestFitsDir(t *testing.T) {
	t.Parallel()
	if got := fitsDir("data/scenes/x/rows.json", ""); got != filepath.Join("data/scenes/x", "maps") {
		t.Errorf("default: got %s", got)
	}
	if got := fitsDir("data/scenes/x/rows.json", "elsewhere"); got != "elsewhere" {
		t.Errorf("given: got %s", got)
	}
}

// ptr returns a pointer to v.
func ptr[T any](v T) *T {
	return &v
}

// TestPickConfirmed checks the pick takes only confirmed rows and repeats for one seed.
func TestPickConfirmed(t *testing.T) {
	t.Parallel()
	var results []Result
	for i := range 30 {
		v := Confirmed
		if i%3 == 0 {
			v = NotFound
		}
		results = append(results, Result{Row: battles.SourceRow{ID: fmt.Sprint(i)}, Verdict: v})
	}
	a, b := pickConfirmed(results, 10, 7), pickConfirmed(results, 10, 7)
	if len(a) != 10 {
		t.Fatalf("pick: want 10, got %d", len(a))
	}
	if diff := cmp.Diff(a, b); diff != "" {
		t.Errorf("same seed mismatch (-a +b):\n%s", diff)
	}
	for _, r := range a {
		if r.Verdict != Confirmed {
			t.Errorf("pick: %s is %s", r.Row.ID, r.Verdict)
		}
	}
	if got := len(pickConfirmed(results[:3], 10, 7)); got != 2 {
		t.Errorf("short pick: want 2, got %d", got)
	}
}
