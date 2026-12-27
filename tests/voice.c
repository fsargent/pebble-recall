#include "voice.h"
#include <assert.h>
#include <stdio.h>
int main(void) {
  VoiceDecoder decoder = {0};
  int lo = getchar(), hi = getchar();
  assert(lo >= 0 && hi >= 0);
  int samples = lo + hi*256;
  for (int i = 0; i < samples; i += 2) {
    int value = getchar();
    assert(value >= 0);
    putchar((uint8_t)voice_sample(&decoder, value & 15));
    if (i + 1 < samples)
      putchar((uint8_t)voice_sample(&decoder, value >> 4));
  }
  assert(getchar() == EOF);
}
