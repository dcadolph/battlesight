package sheetfit

import (
	"crypto/sha1" //nolint:gosec // SHA-1 names files as the manifest lists them.
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

// writeManifestFixture writes one file and a manifest that lists it, and returns the folder.
func writeManifestFixture(t *testing.T, body []byte) (string, Manifest) {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "sheet.jpg"), body, 0o644); err != nil {
		t.Fatal(err)
	}
	s1, s256 := sha1.Sum(body), sha256.Sum256(body) //nolint:gosec // See the import.
	return dir, Manifest{Files: []ManifestFile{{
		Name: "sheet.jpg", Bytes: int64(len(body)), SHA1: hex.EncodeToString(s1[:]), SHA256: hex.EncodeToString(s256[:]),
	}}}
}

// TestManifestCheck checks a matching file, a file with one changed byte, and a missing file.
func TestManifestCheck(t *testing.T) {
	t.Parallel()
	body := []byte("a sheet image stands in here")
	tests := []struct {
		WantProblems bool
		Change       func(dir string)
	}{{ // Test 0: The file matches.
		Change: func(string) {},
	}, { // Test 1: One changed byte in a copy fails.
		WantProblems: true, Change: func(dir string) {
			changed := append([]byte{}, body...)
			changed[5] ^= 1
			if err := os.WriteFile(filepath.Join(dir, "sheet.jpg"), changed, 0o644); err != nil {
				panic(err)
			}
		},
	}, { // Test 2: A missing file fails.
		WantProblems: true, Change: func(dir string) {
			if err := os.Remove(filepath.Join(dir, "sheet.jpg")); err != nil {
				panic(err)
			}
		},
	}}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			dir, m := writeManifestFixture(t, body)
			test.Change(dir)
			res := m.Check(dir)
			if got := len(res[0].Problems) > 0; got != test.WantProblems {
				t.Errorf("problems: want %v, got %v", test.WantProblems, res[0].Problems)
			}
			if err := m.PinFile(filepath.Join(dir, "sheet.jpg")); (err != nil) != test.WantProblems {
				t.Errorf("pin: want error %v, got %v", test.WantProblems, err)
			}
		})
	}
}

// TestManifestFind checks lookups by name and by map id, and a file the manifest lacks.
func TestManifestFind(t *testing.T) {
	t.Parallel()
	m := Manifest{Files: []ManifestFile{{Name: "first-day.jpg"}, {Name: "gett-osm.json"}}}
	if f, ok := m.MapImage("first-day"); !ok || f.Name != "first-day.jpg" {
		t.Errorf("map image: got %v %v", f, ok)
	}
	if _, ok := m.MapImage("gett-osm"); ok {
		t.Error("map image: a JSON file is not a map image")
	}
	dir := t.TempDir()
	path := filepath.Join(dir, "other.jpg")
	if err := os.WriteFile(path, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := m.PinFile(path); !errors.Is(err, ErrManifest) {
		t.Errorf("pin: want %v, got %v", ErrManifest, err)
	}
	if _, err := ReadManifest(filepath.Join(dir, "none.json")); !errors.Is(err, ErrManifest) {
		t.Errorf("read: want %v, got %v", ErrManifest, err)
	}
}
