#include "wrap.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static int width(const char *glyph, unsigned code) {
  if (code == 0x2299)
    return -1;
  if (code == 0xe7)
    assert(!strcmp(glyph, "ç"));
  return code == 'W' ? 2 : 1;
}

int main(void) {
  char line[128];
  const char *s = wrap_line("Français déjà\n\nПривет", line, 10, width);
  assert(!strcmp(line, "Français"));
  s = wrap_line(s, line, 10, width);
  assert(!strcmp(line, "déjà"));
  s = wrap_line(s, line, 10, width);
  assert(!*line);
  s = wrap_line(s, line, 3, width);
  assert(!strcmp(line, "При") && !strcmp(s, "вет"));
  s = wrap_line("W→Ω", line, 3, width);
  assert(!strcmp(line, "W→") && !strcmp(s, "Ω"));
  assert(!wrap_line("a⊙", line, 10, width));
  assert(!wrap_line("a😀", line, 10, width));
  assert(!wrap_line("\xe2\x82", line, 10, width));
  char token[961];
  memset(token, 'x', 960);
  token[960] = 0;
  s = token;
  while (*s) {
    const char *next = wrap_line(s, line, 500, width);
    assert(next > s && strlen(line) <= 127 && next == s + strlen(line));
    s = next;
  }
  assert(s == token + 960);
  puts("Unicode wrapping and fallback passed");
}
