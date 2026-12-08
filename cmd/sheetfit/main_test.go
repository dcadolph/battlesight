package main

import (
	"bytes"
	"crypto/sha1" //nolint:gosec // The manifest names files by SHA-1, not for security.
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/dcadolph/battlesight/internal/sheetfit"
)

// fixtureDir is the made-up sheet's folder.
const fixtureDir = "../../internal/sheetfit/testdata"

// copyFixture copies the made-up sheet, its second copy, and its extract into a new folder with
// a manifest that pins the extract and names both images, and returns the folder.
func copyFixture(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	for _, name := range []string{
		"made.fit.json", "made.picks.a.json", "made.picks.b.json", "made.bars.a.json", "made.bars.b.json",
		"made-copy.picks.a.json", "made-copy.bars.a.json", "made-copy.places.json", "osm.json",
	} {
		data, err := os.ReadFile(filepath.Join(fixtureDir, name))
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, name), data, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	osm, err := os.ReadFile(filepath.Join(dir, "osm.json"))
	if err != nil {
		t.Fatal(err)
	}
	s1, s256 := sha1.Sum(osm), sha256.Sum256(osm) //nolint:gosec // See the import.
	zero := hex.EncodeToString(make([]byte, 32))
	m := sheetfit.Manifest{Files: []sheetfit.ManifestFile{
		{Name: "made.jpg", Bytes: 1, SHA1: "0123456789abcdef0123456789abcdef01234567", SHA256: zero,
			Source: "A made-up sheet.", Rights: "None."},
		{Name: "made-copy.jpg", Bytes: 1, SHA1: "89abcdef0123456789abcdef0123456789abcdef", SHA256: zero,
			Source: "A made-up second copy.", Rights: "None."},
		{Name: "osm.json", Bytes: int64(len(osm)), SHA1: hex.EncodeToString(s1[:]),
			SHA256: hex.EncodeToString(s256[:]), Source: "A made-up extract.", Rights: "None."},
	}}
	data, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "manifest.json"), data, 0o644); err != nil {
		t.Fatal(err)
	}
	return dir
}

// copyArgs returns the copy part's arguments for the fixture in dir, then any extra ones.
func copyArgs(dir string, extra ...string) []string {
	in := func(name string) string { return filepath.Join(dir, name) }
	return append([]string{
		"-manifest", in("manifest.json"), "-osm", in("osm.json"), "-fit", in("made.fit.json"),
		"-fit-bars", in("made.bars.a.json") + "," + in("made.bars.b.json"),
		"-picks", in("made-copy.picks.a.json"), "-bars", in("made-copy.bars.a.json"),
		"-places", in("made-copy.places.json"),
	}, extra...)
}

// fitFiles returns the fit files in dir and the primary's bytes.
func fitFiles(t *testing.T, dir string) ([]string, []byte) {
	t.Helper()
	m, err := filepath.Glob(filepath.Join(dir, "*.fit.json"))
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(dir, "made.fit.json"))
	if err != nil {
		t.Fatal(err)
	}
	return m, data
}

// TestCopyCommand checks the copy part writes the same check the library rebuilds, and writes
// no fit.
func TestCopyCommand(t *testing.T) {
	t.Parallel()
	dir := copyFixture(t)
	_, primaryBefore := fitFiles(t, dir)
	if err := runCopy(copyArgs(dir)); err != nil {
		t.Fatal(err)
	}
	want, err := os.ReadFile(filepath.Join(fixtureDir, "made-copy.copy.json"))
	if err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(filepath.Join(dir, "made-copy.copy.json"))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(want, got) {
		t.Errorf("command output differs from the fixture (-want +got):\n%s",
			cmp.Diff(string(want), string(got)))
	}
	fits, primaryAfter := fitFiles(t, dir)
	if diff := cmp.Diff([]string{filepath.Join(dir, "made.fit.json")}, fits); diff != "" {
		t.Errorf("fit files mismatch (-want +got):\n%s", diff)
	}
	if !bytes.Equal(primaryBefore, primaryAfter) {
		t.Error("the primary's fit changed")
	}
}

// TestCopyWritesNoFit checks every way of asking the copy part for a fit is refused and leaves
// no file, and that fit keeps its two-reader rule.
func TestCopyWritesNoFit(t *testing.T) {
	t.Parallel()
	dir := copyFixture(t)
	nara := filepath.Join(dir, "made-copy.fit.json")
	tests := []struct {
		WantMsg string
		Args    []string
	}{{ // Test 0: The part takes no output path.
		WantMsg: "flag provided but not defined: -out", Args: copyArgs(dir, "-out", nara),
	}, { // Test 1: Nor a fit output path.
		WantMsg: "flag provided but not defined: -fit-out", Args: copyArgs(dir, "-fit-out", nara),
	}, { // Test 2: It takes one pick file, not the two a fit takes.
		WantMsg: "the bar, pick, and places files must sit beside the primary's fit",
		Args:    copyArgs(dir, "-picks", filepath.Join(dir, "made-copy.picks.a.json")+","+nara),
	}, { // Test 3: Picks on the primary's own map are no second copy.
		WantMsg: `the second copy has the primary's map id "made"`,
		Args:    copyArgs(dir, "-picks", filepath.Join(dir, "made.picks.a.json")),
	}}
	for testNum, test := range tests {
		err := runCopy(test.Args)
		if err == nil || !strings.Contains(err.Error(), test.WantMsg) {
			t.Errorf("test %d: want a refusal holding %q, got %v", testNum, test.WantMsg, err)
		}
	}
	fits, _ := fitFiles(t, dir)
	if diff := cmp.Diff([]string{filepath.Join(dir, "made.fit.json")}, fits); diff != "" {
		t.Errorf("fit files mismatch (-want +got):\n%s", diff)
	}
	if m, _ := filepath.Glob(filepath.Join(dir, "*.copy.json")); len(m) != 0 {
		t.Errorf("refused runs wrote %v", m)
	}
	one := []string{
		"-manifest", filepath.Join(dir, "manifest.json"), "-osm", filepath.Join(dir, "osm.json"),
		"-picks", filepath.Join(dir, "made-copy.picks.a.json"),
	}
	if err := runFit(one); !errors.Is(err, errUsage) {
		t.Errorf("fit on one reader's file: want %v, got %v", errUsage, err)
	}
}

// TestCopyPlacesAgainstExtract checks the copy part holds the places file to the pinned extract
// and to its name, and writes nothing when it refuses.
func TestCopyPlacesAgainstExtract(t *testing.T) {
	t.Parallel()
	dir := copyFixture(t)
	path := filepath.Join(dir, "made-copy.places.json")
	in, err := sheetfit.ReadPlacesFile(path)
	if err != nil {
		t.Fatal(err)
	}
	in.File.Places[2].Lon += 2e-7
	data, err := json.MarshalIndent(in.File, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	off := filepath.Join(t.TempDir(), "made-copy.places.json")
	if err := os.WriteFile(path, data, 0o644); err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		WantMsg string
		Args    []string
	}{{ // Test 0: A place whose coordinate is off its element is refused.
		WantMsg: `"Test Ridge": point 39.8363000, -77.2487998 differs from the extract's way 2025`,
		Args:    copyArgs(dir),
	}, { // Test 1: The places file must sit beside the primary's fit.
		WantMsg: "the bar, pick, and places files must sit beside the primary's fit",
		Args:    copyArgs(dir, "-places", off),
	}, { // Test 2: The part takes a places file.
		WantMsg: "copy needs -manifest, -osm, -fit, -fit-bars, -picks, -bars, and -places",
		Args:    copyArgs(dir, "-places", ""),
	}}
	for testNum, test := range tests {
		err := runCopy(test.Args)
		if err == nil || !strings.Contains(err.Error(), test.WantMsg) {
			t.Errorf("test %d: want a refusal holding %q, got %v", testNum, test.WantMsg, err)
		}
	}
	if m, _ := filepath.Glob(filepath.Join(dir, "*.copy.json")); len(m) != 0 {
		t.Errorf("refused runs wrote %v", m)
	}
}
