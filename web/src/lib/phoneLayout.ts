// Phone chrome sits in fixed rows: the masthead, the search box, a third
// header row with the mode rail on the left and the landing toggle on the
// right, and a bottom row of chips above the timeline. Every tap target in
// those rows is at least 44 px tall.

// PHONE_ROW3_TOP is the top edge of the third header row, in px.
export const PHONE_ROW3_TOP = 122;

// PHONE_ROW3_HEIGHT is the height of the third header row, in px: a 44 px
// target plus the landing toggle's padding and border.
export const PHONE_ROW3_HEIGHT = 50;

// PHONE_CHIP_ROW_BOTTOM is the CSS bottom offset of the chip row that sits
// above the timeline, clear of the home indicator.
export const PHONE_CHIP_ROW_BOTTOM = 'calc(116px + env(safe-area-inset-bottom, 0px))';

// PHONE_FEATURED_BOTTOM is the CSS bottom offset of the landing's featured-battle card:
// 8 px above the 44 px chip row, so the card never covers the chips or the timeline.
export const PHONE_FEATURED_BOTTOM = 'calc(168px + env(safe-area-inset-bottom, 0px))';

// SCENE_ROW is the height of one row of the scene stage's bottom bar, in px:
// the chapter rail, or the row of controls.
export const SCENE_ROW = 44;

// SCENE_BAR_PHONE is the height of the scene stage's bottom bar on a phone,
// in px, before the home indicator: the panel's rail and control rows, 2 px
// apart inside its 1 px border and 4 px padding, with 8 px above and below.
export const SCENE_BAR_PHONE = 8 + 1 + 4 + SCENE_ROW + 2 + SCENE_ROW + 4 + 1 + 8;
