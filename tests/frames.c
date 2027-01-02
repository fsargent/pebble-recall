#include "frames.h"
#include <stdio.h>

// Decode exactly one phone packet using the watch decoder.
int main(void) {
  uint8_t input[FRAME_MAX + 1], output[FRAME_MAX + 1];
  size_t size = fread(input, 1, sizeof(input), stdin);
  if (!size || size > FRAME_MAX)
    return 1;
  uint8_t *cursor = input;
  int frames = 0;
  while (cursor < input + size) {
    int len = expand_frame(&cursor, input + size, output, FRAME_MAX);
    if (!len || ++frames > FRAME_COUNT)
      return 1;
    if (fwrite(output, 1, len, stdout) != (size_t)len)
      return 1;
  }
  return 0;
}
