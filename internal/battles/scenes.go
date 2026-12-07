package battles

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"
)

// Scene file names inside a battle's folder.
const (
	sceneFileName = "scene.json"
	rowsFileName  = "rows.json"
)

// Scenes is a thread-safe registry of curated scenes loaded from a folder that holds one
// folder per battle, each with a scene.json. Watch reloads it when any scene file changes.
type Scenes struct {
	// mu guards byID during reload.
	mu sync.RWMutex
	// byID maps battle ID to its scene.
	byID map[string]Scene
}

// NewScenes returns an empty scene registry.
func NewScenes() *Scenes {
	return &Scenes{byID: map[string]Scene{}}
}

// Load reads every <dir>/<battle id>/scene.json and replaces the registry's scenes. A missing
// folder is not an error. A battle folder with no scene.json is skipped. Returns the number of
// scenes loaded.
func (s *Scenes) Load(dir string) (int, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return 0, nil
		}
		return 0, fmt.Errorf("read scenes folder: %w", err)
	}
	byID := map[string]Scene{}
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		sc, ok, err := ReadScene(filepath.Join(dir, e.Name(), sceneFileName))
		if err != nil {
			return 0, err
		}
		if !ok {
			continue
		}
		if sc.BattleID != e.Name() {
			return 0, fmt.Errorf("%w: folder %s holds battle %q", ErrScene, e.Name(), sc.BattleID)
		}
		byID[sc.BattleID] = sc
	}
	s.mu.Lock()
	s.byID = byID
	s.mu.Unlock()
	return len(byID), nil
}

// Watch polls the scenes folder every interval and reloads when any scene file's time
// changes. A bad save is logged and the last good scenes stay served. Returns when ctx ends.
func (s *Scenes) Watch(ctx context.Context, dir string, interval time.Duration) {
	if dir == "" {
		return
	}
	if interval <= 0 {
		interval = time.Second
	}
	last := sceneStamp(dir)
	t := time.NewTicker(interval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			now := sceneStamp(dir)
			if now == last {
				continue
			}
			last = now
			n, err := s.Load(dir)
			if err != nil {
				log.Printf("scenes hot-reload failed (%s): %v", dir, err)
				continue
			}
			log.Printf("scenes hot-reloaded: %d scenes from %s", n, dir)
		}
	}
}

// Get returns the scene for a battle, or false if none exists.
func (s *Scenes) Get(id string) (Scene, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	sc, ok := s.byID[id]
	return sc, ok
}

// Has reports whether the battle has a scene.
func (s *Scenes) Has(id string) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	_, ok := s.byID[id]
	return ok
}

// IDs returns the sorted battle IDs that have scenes.
func (s *Scenes) IDs() []string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	ids := make([]string, 0, len(s.byID))
	for id := range s.byID {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	return ids
}

// sceneStamp sums the modification times and sizes of every scene file under dir, so any
// edit, addition, or removal changes it.
func sceneStamp(dir string) int64 {
	paths, _ := filepath.Glob(filepath.Join(dir, "*", sceneFileName))
	var sum int64
	for _, p := range paths {
		if info, err := os.Stat(p); err == nil {
			sum += info.ModTime().UnixNano() + info.Size()
		}
	}
	return sum + int64(len(paths))
}

// ReadScene reads one scene file. It reports false with no error when the file does not exist.
// Unknown fields are refused, so a misspelled field fails loudly instead of being dropped.
func ReadScene(path string) (Scene, bool, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return Scene{}, false, nil
		}
		return Scene{}, false, fmt.Errorf("read scene: %w", err)
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	var sc Scene
	if err := dec.Decode(&sc); err != nil {
		return Scene{}, false, fmt.Errorf("%w: %s: %w", ErrScene, path, err)
	}
	return sc, true, nil
}

// ReadSourceRows reads a battle's rows.json into a map keyed by row id. A missing file gives
// an empty map. Two rows with one id is an error.
func ReadSourceRows(path string) (map[string]SourceRow, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return map[string]SourceRow{}, nil
		}
		return nil, fmt.Errorf("read rows: %w", err)
	}
	var rows []SourceRow
	if err := json.Unmarshal(data, &rows); err != nil {
		return nil, fmt.Errorf("%w: %s: %w", ErrScene, path, err)
	}
	out := make(map[string]SourceRow, len(rows))
	for _, r := range rows {
		if _, dup := out[r.ID]; dup {
			return nil, fmt.Errorf("%w: %s: row %q twice", ErrScene, path, r.ID)
		}
		out[r.ID] = r
	}
	return out, nil
}

// MarshalScene writes a scene the one way scene files are written: two-space indent and a
// closing newline, so a file read and written back is unchanged byte for byte.
func MarshalScene(sc Scene) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(sc); err != nil {
		return nil, fmt.Errorf("encode scene: %w", err)
	}
	return buf.Bytes(), nil
}
