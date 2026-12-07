package sheetfit

import (
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

// madeImageFile writes an image whose red and green give each pixel's x and y, and returns its
// path.
func madeImageFile(t *testing.T) string {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 300, 200))
	for y := range 200 {
		for x := range 300 {
			img.Set(x, y, color.RGBA{R: uint8(x % 256), G: uint8(y), B: 77, A: 255})
		}
	}
	path := filepath.Join(t.TempDir(), "made.png")
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := png.Encode(f, img); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
	return path
}

// TestCutCrop checks a crop pixel maps back to its full-image pixel through the offset and the
// scale, and that grid lines fall on full-image multiples of the grid.
func TestCutCrop(t *testing.T) {
	t.Parallel()
	img, err := DecodeImage(madeImageFile(t))
	if err != nil {
		t.Fatal(err)
	}
	const ox, oy, scale = 120, 60, 2
	crop, err := CutCrop(img, ox, oy, 100, 80, 50, scale)
	if err != nil {
		t.Fatal(err)
	}
	if b := crop.Bounds(); b.Dx() != 200 || b.Dy() != 160 {
		t.Fatalf("size: want 200 by 160, got %d by %d", b.Dx(), b.Dy())
	}
	for _, c := range [][2]int{{41, 61}, {150, 141}, {199, 159}} {
		got := crop.RGBAAt(c[0], c[1])
		fx, fy := ox+c[0]/scale, oy+c[1]/scale
		if int(got.R) != fx || int(got.G) != fy {
			t.Errorf("crop pixel %v: want full pixel %d,%d, got %d,%d", c, fx, fy, got.R, got.G)
		}
	}
	if got := crop.RGBAAt((150-ox)*scale, 100); got != gridColor {
		t.Errorf("grid line at x 150: got %v", got)
	}
	if got := crop.RGBAAt(100, (100-oy)*scale); got != gridColor {
		t.Errorf("grid line at y 100: got %v", got)
	}
}

// TestCutCropRefuses checks the crops that cannot be cut.
func TestCutCropRefuses(t *testing.T) {
	t.Parallel()
	img := image.NewRGBA(image.Rect(0, 0, 50, 50))
	tests := []struct {
		X, Y, W, H, Grid, Scale int
	}{
		{X: 0, Y: 0, W: 0, H: 10, Grid: 10, Scale: 1},   // Test 0: No width.
		{X: 45, Y: 0, W: 10, H: 10, Grid: 10, Scale: 1}, // Test 1: Off the right edge.
		{X: -1, Y: 0, W: 10, H: 10, Grid: 10, Scale: 1}, // Test 2: Off the left edge.
		{X: 0, Y: 0, W: 10, H: 10, Grid: 0, Scale: 1},   // Test 3: No grid.
		{X: 0, Y: 0, W: 10, H: 10, Grid: 10, Scale: 9},  // Test 4: Scale too large.
	}
	for testNum, test := range tests {
		t.Run(fmt.Sprintf("test %d", testNum), func(t *testing.T) {
			t.Parallel()
			if _, err := CutCrop(img, test.X, test.Y, test.W, test.H, test.Grid, test.Scale); !errors.Is(err, ErrCrop) {
				t.Errorf("want %v, got %v", ErrCrop, err)
			}
		})
	}
}
