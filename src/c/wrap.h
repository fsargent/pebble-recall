#pragma once
#include <string.h>
// The font has no kerning, so glyph advances add up exactly. Return the
// next unread byte, keeping explicit line breaks and splitting long words
// only at UTF-8 boundaries. A negative advance requests the bitmap font.
static const char *wrap_line(const char *s, char line[128], int width,
                             int (*advance)(const char *, unsigned)) {
  const char *start = s, *space = NULL;
  while (*s && *s != '\n') {
    unsigned c = (unsigned char)*s;
    int n = c < 128 ? 1 : c >= 194 && c < 224 ? 2 : c >= 224 && c < 240 ? 3 : 0;
    if (!n)
      return NULL;
    unsigned code = n == 1 ? c : c & (n == 2 ? 31 : 15);
    for (int i = 1; i < n; i++) {
      if ((s[i] & 192) != 128)
        return NULL;
      code = (code << 6) | (s[i] & 63);
    }
    char glyph[4] = {0};
    memcpy(glyph, s, n);
    int dx = advance(glyph, code);
    if (dx < 0)
      return NULL;
    if (*s == ' ' && s > start)
      space = s;
    if (s > start && (dx > width || s - start + n >= 128)) {
      if (space)
        s = space;
      break;
    }
    width -= dx;
    s += n;
  }
  memcpy(line, start, s - start);
  line[s - start] = 0;
  if (*s == '\n')
    return s + 1;
  while (*s == ' ')
    s++;
  return s;
}
