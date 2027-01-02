#include <assert.h>
#include <stdio.h>
#include "practice.h"

int main(void) {
  StudyStreak s = {0};
  int day = study_day(2024, 365);
  assert(studied(&s, day) && s.length == 1);
  assert(!studied(&s, day) && s.length == 1);
  assert(studied(&s, study_day(2025, 0)) && s.length == 2);
  assert(studied(&s, day + 3) && s.length == 1);
  assert(study_day(2026, 0) == study_day(2025, 364) + 1);
  Contact c = {.x=100, .y=100, .offset=25};
  assert(gesture(&c, 99, 104, true, false) == TAP_CARD);
  assert(gesture(&c, 101, 78, false, false) == DRAG_CARD);
  assert(drag_offset(c, 78, 90) == 47);
  assert(drag_offset(c, 180, 90) == 0);
  assert(drag_offset(c, 0, 90) == 90);
  assert(gesture(&c, 100, 100, true, false) == DRAG_CARD);
  assert(gesture(&c, 100, 35, true, true) == NEXT_DECK);
  assert(gesture(&c, 100, 160, true, true) == PREV_DECK);
  c.moved=false;
  assert(gesture(&c, 185, 103, true, false) == GO_BACK);
  assert(gesture(&c, 20, 103, true, false) == NO_GESTURE);
  for (int round = 0; round <= 1; ++round) {
    int w = round ? 260 : 200, h = round ? 260 : 228;
    int x = w - (round ? 27 : 11);
    assert(tap_target(x, h/4, w,h,x,false,true,true) == TOP_ICON);
    assert(tap_target(x, h/2, w,h,x,false,true,true) == MIDDLE_ICON);
    assert(tap_target(x, h-h/4, w,h,x,false,true,true) == BOTTOM_ICON);
    assert(tap_target(x, h/2, w,h,x,false,false,false) == MIDDLE_ICON);
    assert(tap_target(x, h/2, w,h,x,true,false,false) == MIDDLE_ICON);
    assert(tap_target(x, h/4, w,h,x,false,false,false) == CARD_BODY);
    assert(tap_target(x, h/4, w,h,x,true,false,false) == TOP_ICON);
    assert(tap_target(x, h/2, w,h,x,true,false,true) == SHOW_RATINGS);
    assert(tap_target(w/2,h-h/7,w,h,x,true,false,true) == SHOW_RATINGS);
    assert(tap_target(w/2,h-h/7,w,h,x,true,false,false) == CARD_BODY);
    assert(tap_target(w/2,h/4,w,h,x,false,true,true) == CARD_BODY);
    // The answer text and footer share a target, including slight finger drift.
    for (int y = h/4; y <= h-10; y += 5)
      assert(tap_target(w/2,y,w,h,x,true,false,true) == SHOW_RATINGS);
    assert(tap_target(x,h/4,w,h,x,true,false,true) == TOP_ICON);
    assert(tap_target(x,h-h/4,w,h,x,true,false,true) == BOTTOM_ICON);
    assert(tap_target(w/2,h/2,w,h,x,false,true,true) == CARD_BODY);
    assert(tap_target(w/2,h/2,w,h,x,true,false,false) == CARD_BODY);
    Contact drag = {.x=x, .y=h/4};
    assert(gesture(&drag,x,h/2,false,false) == DRAG_CARD);
    assert(gesture(&drag,x,h/4,true,false) != TAP_CARD);
  }
  puts("Right-side icon targets and long-answer rating shortcut passed");
  puts("Touch navigation, drag bounds and daily study streak passed");
}
