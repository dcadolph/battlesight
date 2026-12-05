// While an overlay owns the screen (replay, war pane, war cinematic, history
// sweep), the app keeps the BattleSight home pill at the top left. The
// Support Ukraine button stays on the bare globe only. Overlay chrome keeps
// clear of the home pill with these offsets.

// OVERLAY_ROW_TOP is the top edge of both corner pills, in px.
export const OVERLAY_ROW_TOP = 12;

// OVERLAY_BAND is the height of the top band the corner pills own, in px.
// Overlay chrome that spans the width starts below it.
export const OVERLAY_BAND = 64;

// OVERLAY_HOME_CLEARANCE is the left inset that clears the home pill, in px.
export const OVERLAY_HOME_CLEARANCE = 184;

// OVERLAY_RIGHT_INSET is the right inset of overlay chrome that spans the
// width, in px.
export const OVERLAY_RIGHT_INSET = 16;
