#pragma once
#include "heatshrink/heatshrink_decoder.h"
#include <stdbool.h>
#include <stdint.h>

// Each frame starts with little-endian compressed size, original size and
// Fletcher-16 of the original bytes. No decoder state crosses frame boundaries.
#define FRAME_MAX 3072
#define FRAME_COUNT 6
static unsigned little16(const uint8_t *p) { return p[0] | (p[1] << 8); }

static int expand_frame(uint8_t **cursor, const uint8_t *end, uint8_t *out,
                        unsigned limit) {
  static heatshrink_decoder decoder;
  uint8_t *header = *cursor;
  if (end - header < 6)
    return 0;
  unsigned size = little16(header), expected = little16(header + 2);
  if (!size || size + 6 >= expected || expected > limit ||
      expected > FRAME_MAX || size + 6 > (unsigned)(end - header))
    return 0;
  uint8_t *p = header + 6;
  heatshrink_decoder_reset(&decoder);
  size_t written = 0;
  while (size) {
    size_t consumed = 0;
    if (heatshrink_decoder_sink(&decoder, p, size, &consumed) < 0 || !consumed)
      return 0;
    p += consumed;
    size -= consumed;
    int status;
    do {
      size_t n = 0;
      // One extra byte distinguishes an exact fit from a truncated output.
      status = heatshrink_decoder_poll(&decoder, out + written,
                                       expected + 1 - written, &n);
      written += n;
      if (status < 0 || written > expected)
        return 0;
    } while (status == HSDR_POLL_MORE);
  }
  if (written != expected ||
      heatshrink_decoder_finish(&decoder) != HSDR_FINISH_DONE)
    return 0;
  unsigned a = 0, b = 0;
  for (unsigned j = 0; j < written; j++) {
    a = (a + out[j]) % 255;
    b = (b + a) % 255;
  }
  if ((a | (b << 8)) != little16(header + 4))
    return 0;
  *cursor = p;
  return (int)written;
}
