package sheetfit

import (
	"fmt"
	"image"
	"image/color"
	"image/draw"
	_ "image/jpeg" // Sheets are JPEG scans.
	_ "image/png"  // Test sheets are PNG.
	"os"
	"strconv"
)

// CropInfo is written beside a crop so every pick read on it is a full-image pixel.
type CropInfo struct {
	// Image is the sheet image's file name.
	Image string `json:"image"`
	// SHA1 is the sheet image's SHA-1.
	SHA1 string `json:"sha1"`
	// Offset is the full-image pixel of the crop's top left corner.
	Offset [2]int `json:"offset"`
	// Size is the crop's width and height in full-image pixels.
	Size [2]int `json:"size"`
	// Grid is the spacing of the grid lines in full-image pixels. Each line is labeled with its
	// full-image coordinate.
	Grid int `json:"grid"`
	// Scale is how many crop pixels stand for one full-image pixel. A crop pixel (cx, cy) is the
	// full-image pixel (offset x + cx / scale, offset y + cy / scale).
	Scale int `json:"scale"`
}

// Crop colors.
var (
	gridColor  = color.RGBA{R: 230, G: 0, B: 160, A: 255}
	labelInk   = color.RGBA{R: 0, G: 0, B: 0, A: 255}
	labelPaper = color.RGBA{R: 255, G: 255, B: 255, A: 255}
)

// DecodeImage reads a JPEG or PNG image file.
func DecodeImage(path string) (image.Image, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrCrop, err)
	}
	defer func() { _ = f.Close() }()
	img, _, err := image.Decode(f)
	if err != nil {
		return nil, fmt.Errorf("%w: decode %s: %w", ErrCrop, path, err)
	}
	return img, nil
}

// CutCrop cuts the rectangle at (x, y) of size w by h from the full image, enlarges it by
// scale, and draws a grid every grid full-image pixels labeled in full-image pixels.
func CutCrop(img image.Image, x, y, w, h, grid, scale int) (*image.RGBA, error) {
	b := img.Bounds()
	switch {
	case w <= 0 || h <= 0:
		return nil, fmt.Errorf("%w: size %d by %d", ErrCrop, w, h)
	case x < 0 || y < 0 || x+w > b.Dx() || y+h > b.Dy():
		return nil, fmt.Errorf("%w: rectangle %d,%d %dx%d leaves the %dx%d image",
			ErrCrop, x, y, w, h, b.Dx(), b.Dy())
	case grid <= 0:
		return nil, fmt.Errorf("%w: grid %d", ErrCrop, grid)
	case scale < 1 || scale > 8:
		return nil, fmt.Errorf("%w: scale %d is outside 1 to 8", ErrCrop, scale)
	}
	out := image.NewRGBA(image.Rect(0, 0, w*scale, h*scale))
	for cy := range h * scale {
		for cx := range w * scale {
			out.Set(cx, cy, img.At(b.Min.X+x+cx/scale, b.Min.Y+y+cy/scale))
		}
	}
	first := func(o int) int { return (o + grid - 1) / grid * grid }
	for gx := first(x); gx < x+w; gx += grid {
		draw.Draw(out, image.Rect((gx-x)*scale, 0, (gx-x)*scale+1, h*scale), image.NewUniform(gridColor),
			image.Point{}, draw.Src)
	}
	for gy := first(y); gy < y+h; gy += grid {
		draw.Draw(out, image.Rect(0, (gy-y)*scale, w*scale, (gy-y)*scale+1), image.NewUniform(gridColor),
			image.Point{}, draw.Src)
	}
	for gx := first(x); gx < x+w; gx += grid {
		drawLabel(out, (gx-x)*scale+2, 2, strconv.Itoa(gx))
	}
	strip := 7*labelDot + 4
	for gy := first(y); gy < y+h; gy += grid {
		drawLabel(out, 2, max((gy-y)*scale+2, strip), strconv.Itoa(gy))
	}
	return out, nil
}

// glyphs holds the digits as three by five bitmaps, one row a string.
var glyphs = map[rune][5]string{
	'0': {"111", "101", "101", "101", "111"},
	'1': {"010", "110", "010", "010", "111"},
	'2': {"111", "001", "111", "100", "111"},
	'3': {"111", "001", "111", "001", "111"},
	'4': {"101", "101", "111", "001", "001"},
	'5': {"111", "100", "111", "001", "111"},
	'6': {"111", "100", "111", "101", "111"},
	'7': {"111", "001", "001", "001", "001"},
	'8': {"111", "101", "111", "101", "111"},
	'9': {"111", "101", "111", "001", "111"},
}

// labelDot is how many crop pixels make one dot of a glyph.
const labelDot = 2

// drawLabel draws text in black digits on a white box with its top left at (x, y).
func drawLabel(dst *image.RGBA, x, y int, text string) {
	w := (len(text)*4 + 1) * labelDot
	draw.Draw(dst, image.Rect(x, y, x+w, y+7*labelDot), image.NewUniform(labelPaper), image.Point{},
		draw.Src)
	for i, r := range text {
		g, ok := glyphs[r]
		if !ok {
			continue
		}
		for row, bits := range g {
			for col, bit := range bits {
				if bit != '1' {
					continue
				}
				px, py := x+(1+i*4+col)*labelDot, y+(1+row)*labelDot
				draw.Draw(dst, image.Rect(px, py, px+labelDot, py+labelDot), image.NewUniform(labelInk),
					image.Point{}, draw.Src)
			}
		}
	}
}
