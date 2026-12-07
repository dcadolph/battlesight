package sheetfit

import (
	"bytes"
	"crypto/sha1" //nolint:gosec // SHA-1 names the sheets as Commons lists them, not for security.
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// Manifest lists the input files a battle's maps are read from.
type Manifest struct {
	// Files holds one entry a file.
	Files []ManifestFile `json:"files"`
}

// ManifestFile is one input file and how to know it again.
type ManifestFile struct {
	// Name is the file's name in the maps folder.
	Name string `json:"name"`
	// Bytes is the file's size.
	Bytes int64 `json:"bytes"`
	// SHA1 is the file's SHA-1, in hex.
	SHA1 string `json:"sha1"`
	// SHA256 is the file's SHA-256, in hex.
	SHA256 string `json:"sha256"`
	// Source says where the file came from.
	Source string `json:"source"`
	// Rights is the file's rights line.
	Rights string `json:"rights"`
}

// Hash is a file's size and its two hashes.
type Hash struct {
	// Bytes is the file's size.
	Bytes int64
	// SHA1 is the file's SHA-1, in hex.
	SHA1 string
	// SHA256 is the file's SHA-256, in hex.
	SHA256 string
}

// ReadManifest reads a manifest file. Unknown fields are refused.
func ReadManifest(path string) (Manifest, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return Manifest{}, fmt.Errorf("%w: %w", ErrManifest, err)
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	var m Manifest
	if err := dec.Decode(&m); err != nil {
		return Manifest{}, fmt.Errorf("%w: %s: %w", ErrManifest, path, err)
	}
	if len(m.Files) == 0 {
		return Manifest{}, fmt.Errorf("%w: %s: lists no file", ErrManifest, path)
	}
	return m, nil
}

// File returns the entry named name.
func (m Manifest) File(name string) (ManifestFile, bool) {
	for _, f := range m.Files {
		if f.Name == name {
			return f, true
		}
	}
	return ManifestFile{}, false
}

// MapImage returns the image entry of a map sheet: the file whose name without its extension
// is the map id.
func (m Manifest) MapImage(mapID string) (ManifestFile, bool) {
	for _, f := range m.Files {
		if strings.TrimSuffix(f.Name, filepath.Ext(f.Name)) == mapID && !strings.HasSuffix(f.Name, ".json") {
			return f, true
		}
	}
	return ManifestFile{}, false
}

// HashFile returns the size and hashes of the file at path.
func HashFile(path string) (Hash, error) {
	f, err := os.Open(path)
	if err != nil {
		return Hash{}, fmt.Errorf("hash: %w", err)
	}
	defer func() { _ = f.Close() }()
	s1, s256 := sha1.New(), sha256.New() //nolint:gosec // See the import.
	n, err := io.Copy(io.MultiWriter(s1, s256), f)
	if err != nil {
		return Hash{}, fmt.Errorf("hash %s: %w", path, err)
	}
	return Hash{Bytes: n, SHA1: hex.EncodeToString(s1.Sum(nil)), SHA256: hex.EncodeToString(s256.Sum(nil))}, nil
}

// Verify checks the file at path against the entry and returns each difference.
func (f ManifestFile) Verify(path string) ([]string, error) {
	h, err := HashFile(path)
	if err != nil {
		return nil, err
	}
	var diffs []string
	if h.Bytes != f.Bytes {
		diffs = append(diffs, fmt.Sprintf("bytes %d, manifest %d", h.Bytes, f.Bytes))
	}
	if h.SHA1 != f.SHA1 {
		diffs = append(diffs, fmt.Sprintf("sha1 %s, manifest %s", h.SHA1, f.SHA1))
	}
	if h.SHA256 != f.SHA256 {
		diffs = append(diffs, fmt.Sprintf("sha256 %s, manifest %s", h.SHA256, f.SHA256))
	}
	return diffs, nil
}

// CheckResult is one file's check against the manifest.
type CheckResult struct {
	// Name is the file's name.
	Name string
	// Problems lists what differs or why the file could not be read. Empty means it matches.
	Problems []string
}

// Check rehashes every file the manifest lists, in the folder dir.
func (m Manifest) Check(dir string) []CheckResult {
	out := make([]CheckResult, 0, len(m.Files))
	for _, f := range m.Files {
		res := CheckResult{Name: f.Name}
		diffs, err := f.Verify(filepath.Join(dir, f.Name))
		switch {
		case err != nil:
			res.Problems = []string{err.Error()}
		default:
			res.Problems = diffs
		}
		out = append(out, res)
	}
	return out
}

// PinFile checks that the file at path is the manifest entry of the same name, byte for byte.
func (m Manifest) PinFile(path string) error {
	name := filepath.Base(path)
	f, ok := m.File(name)
	if !ok {
		return fmt.Errorf("%w: %s is not in the manifest", ErrManifest, name)
	}
	diffs, err := f.Verify(path)
	if err != nil {
		return fmt.Errorf("%w: %w", ErrManifest, err)
	}
	if len(diffs) > 0 {
		return fmt.Errorf("%w: %s: %s", ErrManifest, name, strings.Join(diffs, "; "))
	}
	return nil
}
