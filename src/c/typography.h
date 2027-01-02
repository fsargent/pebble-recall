#pragma once
#include "wrap.h"
#include <@pblkit/pebble-fctx/fctx.h>
#include <@pblkit/pebble-fctx/ffont.h>

static FFont *study_font;
static int cap, leading;
static bool vector_text;

static int advance(const char *glyph, unsigned code) {
  // v2 font ranges are half-open and sorted. Binary search before the library
  // can substitute a missing glyph so the whole side gets a consistent fallback.
  const FGlyphRange *ranges = (const FGlyphRange *)(study_font + 1);
  int lo = 0, hi = study_font->glyph_index_length - 1;
  while (lo <= hi) {
    int mid = (lo + hi) >> 1;
    if (code < ranges[mid].begin)
      hi = mid - 1;
    else if (code >= ranges[mid].end)
      lo = mid + 1;
    else
      return ffont_string_width(study_font, glyph, cap);
  }
  return -1;
}

// The measurement and drawing passes share the same line breaks. Keep
// only one line in RAM, and read outlines only for lines on screen.
static int typeset(const char *s, int width, FContext *f, int y, int height) {
  char line[128];
  int lines = 0;
  while (*s) {
    s = wrap_line(s, line, INT_TO_FIXED(width - 6), advance);
    if (!s)
      return 0;
    if (f && y + leading > 0 && y < height && *line) {
      fctx_set_offset(f, FPointI(travel ? 3 : width / 2, y + leading / 2));
      fctx_begin_fill(f);
      fctx_draw_string(f, line, study_font,
                       travel ? GTextAlignmentLeft : GTextAlignmentCenter,
                       FTextAnchorMiddle);
      fctx_end_fill(f);
    }
    lines++;
    y += leading;
    if (f && y >= height)
      break;
  }
  return lines * leading;
}
static int measure_card(const char *s, int width, int screen) {
  if (!*s)
    return 0;
  if (!study_font)
    study_font = ffont_create_from_resource_streamed(RESOURCE_ID_CARD_TYPE);
  if (!study_font)
    return 0;
  cap = screen >= 200 ? 12 : (picture ? 9 : 11);
  leading = 18;
  int size = typeset(s, width, NULL, 0, 0);
  if (size == 18 && !picture && !strchr(s, '\n')) {
    cap = ffont_fit_cap_height(study_font, s, screen >= 200 ? 32 : 22,
                               INT_TO_FIXED(width - 6));
    size = leading = cap * 2;
  }
  return size;
}
static bool draw_card_text(Layer *layer, GContext *ctx) {
  FContext f;
  if (!fctx_init_context_layer(&f, ctx, layer))
    return false;
  GSize size = layer_get_bounds(layer).size;
  fctx_set_text_cap_height(&f, study_font, cap);
  fctx_set_fill_color(&f, GColorWhite);
  typeset(rendered, size.w, &f, caption_top - offset_y, size.h);
  fctx_deinit_context(&f);
  return true;
}
static void study_progress(GContext *ctx, int w, int h, GColor color) {
  int total = limits[option];
  if (!total)
    return;
  int done = total - left;
  FContext f;
#ifdef PBL_ROUND
  if (!fctx_init_context_rect(&f, ctx, GRect(0, 0, w, h / 3)))
    return;
  for (int i = 0; i < total; i++) {
    fctx_set_fill_color(&f, i < done    ? MINT
                            : i == done ? color
                                        : GColorDarkGray);
    fctx_begin_fill(&f);
    fctx_draw_arc_line(
        &f, FPointI(w / 2, h / 2), INT_TO_FIXED(w / 2 - 5),
        INT_TO_FIXED(i == done ? 5 : 3),
        7 * TRIG_MAX_ANGLE / 8 + i * TRIG_MAX_ANGLE / (4 * total) +
            (total > 10 ? 155 : 370),
        7 * TRIG_MAX_ANGLE / 8 + (i + 1) * TRIG_MAX_ANGLE / (4 * total) -
            (total > 10 ? 155 : 370),
        FCapRound);
    fctx_end_fill(&f);
  }
#else
  if (!fctx_init_context_rect(&f, ctx, GRect(0, 0, w, 14)))
    return;
  for (int i = 0; i < total; i++) {
    int step = (w - 16) / total, x = (w - step * total) / 2 + i * step;
    fctx_set_fill_color(
        &f, i < done    ? MINT
            : i == done ? color
                        : PBL_IF_COLOR_ELSE(GColorDarkGray, GColorWhite));
    fctx_begin_fill(&f);
    fctx_draw_line(&f, FPointI(x + 2, 7), FPointI(x + step - 2, 7),
                   INT_TO_FIXED(i == done  ? 5
                                : i < done ? 3
                                           : 1),
                   FCapRound);
    fctx_end_fill(&f);
  }
#endif
  fctx_deinit_context(&f);
}
static bool study_thumb(GContext *ctx, int x, int y, bool up) {
  FContext f;
  if (!fctx_init_context_rect(&f, ctx, GRect(x - 10, y - 10, 20, 20)))
    return false;
  fctx_set_fill_color(&f, up ? MINT : GOLD);
  fctx_begin_fill(&f);
  int s = up ? 1 : -1;
  fctx_draw_line(&f, FPointI(x - 7, y - s), FPointI(x - 7, y + 6 * s),
                 INT_TO_FIXED(3), FCapRound);
  FPoint pts[] = {FPointI(x - 4, y - 2 * s), FPointI(x, y - 6 * s),
                  FPointI(x + 1, y - 9 * s), FPointI(x + 3, y - 8 * s),
                  FPointI(x + 3, y - 6 * s), FPointI(x + 2, y - 3 * s),
                  FPointI(x + 7, y - 3 * s), FPointI(x + 9, y - s),
                  FPointI(x + 7, y + 6 * s), FPointI(x + 5, y + 8 * s),
                  FPointI(x - 1, y + 8 * s), FPointI(x - 4, y + 6 * s)};
  fctx_draw_path(&f, pts, ARRAY_LENGTH(pts));
  fctx_end_fill(&f);
  fctx_deinit_context(&f);
  return true;
}
