package battles

import "errors"

// ErrWarAlias reports a wars registry whose aliases collide.
var ErrWarAlias = errors.New("war alias conflict")

// ErrScene reports a scene or rows file that cannot be read as a scene.
var ErrScene = errors.New("bad scene file")
