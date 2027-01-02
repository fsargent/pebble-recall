#pragma once
#include <stdbool.h>
#include <stdint.h>

// Calendar days avoid 23- and 25-hour days at daylight-saving changes.
typedef struct {
  int32_t day, length;
} StudyStreak;

static inline int study_day(int year, int day_of_year) {
  int y = year - 1;
  return y * 365 + y / 4 - y / 100 + y / 400 + day_of_year;
}

static inline bool studied(StudyStreak *s, int day) {
  if (s->day == day)
    return false;
  s->length = day == s->day + 1 ? s->length + 1 : 1;
  s->day = day;
  return true;
}

typedef enum { NO_GESTURE, TAP_CARD, PREV_DECK, NEXT_DECK, GO_BACK, DRAG_CARD } Gesture;
typedef struct {
  int x, y, offset;
  bool moved, vertical;
} Contact;

static inline Gesture gesture(Contact *c, int x, int y, bool release, bool menu) {
  int dx = x - c->x, dy = y - c->y;
  int ax = dx < 0 ? -dx : dx, ay = dy < 0 ? -dy : dy;
  if (!c->moved && (ax > 10 || ay > 10)) {
    c->moved = true;
    c->vertical = ay > ax;
  }
  if (!c->moved)
    return release ? TAP_CARD : NO_GESTURE;
  if (c->vertical && !menu)
    return DRAG_CARD;
  if (!release)
    return NO_GESTURE;
  if (menu && c->vertical && ay >= 32 && ay > ax)
    return dy < 0 ? NEXT_DECK : PREV_DECK;
  if (!menu && !c->vertical && dx >= 48 && dx > 2 * ay)
    return GO_BACK;
  return NO_GESTURE;
}

static inline int drag_offset(Contact c, int y, int travel) {
  int value = c.offset + c.y - y;
  return value < 0 ? 0 : value > travel ? travel : value;
}

// Match the physical button positions so swapped controls follow the artwork.
typedef enum { CARD_BODY, TOP_ICON, MIDDLE_ICON, BOTTOM_ICON, SHOW_RATINGS } TapTarget;

static inline TapTarget tap_target(int x, int y, int w, int h, int side,
                                   bool scrolling, bool thumbs, bool answer_side) {
  // A tap on a scrolling answer reveals the thumbs. Only the arrows scroll.
  TapTarget body = scrolling && answer_side ? SHOW_RATINGS : CARD_BODY;
  if (x < side - 21 || x >= w)
    return body;
  if ((thumbs || !answer_side) && y >= h / 2 - 22 && y <= h / 2 + 22)
    return MIDDLE_ICON;
  if (!scrolling && !thumbs)
    return body;
  if (y >= h / 4 - 22 && y <= h / 4 + 22)
    return TOP_ICON;
  if (y >= h - h / 4 - 22 && y <= h - h / 4 + 22)
    return BOTTOM_ICON;
  return body;
}
