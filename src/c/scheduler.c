#include "scheduler.h"

// FSRS-7 default parameters, specialized to Again (1) and Good (3).
// https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm
// Pebble has no libm. Range reduction keeps both series near zero.
static float exponential(float x) {
  int n = 0;
  while (x > .35f) {
    x -= .69314718f;
    n++;
  }
  while (x < -.35f) {
    x += .69314718f;
    n--;
  }
  float y =
      1 + x * (1 + x * (.5f + x * (1.f / 6 + x * (1.f / 24 +
                                                  x * (1.f / 120 + x / 720)))));
  while (n > 0) {
    y *= 2;
    n--;
  }
  while (n < 0) {
    y *= .5f;
    n++;
  }
  return y;
}

static float power(float x, float exponent) {
  int n = 0;
  while (x > 1.414214f) {
    x *= .5f;
    n++;
  }
  while (x < .707106f) {
    x *= 2;
    n--;
  }
  float z = (x - 1) / (x + 1), q = z * z;
  float log_x =
      n * .69314718f +
      2 * z * (1 + q * (1.f / 3 + q * (1.f / 5 + q * (1.f / 7 + q / 9))));
  return exponential(exponent * log_x);
}

static float bound(float x, float low, float high) {
  return x < low ? low : x > high ? high : x;
}

typedef struct {
  float fast_decay, fast_rate, slow_rate, fast_weight;
} Curve;

static Curve curve(const Card *c) {
  float d = .1567f * power(c->fast, .0048f);
  float a = .1433f, b = .7145f * power(c->slow, .5667f) *
                        exponential(-.1266f * (c->difficulty - 5));
  return (Curve){d, (power(.2421f, -1 / d) - 1) / c->fast,
                 (power(.9464f, -1 / .0801f) - 1) *
                     exponential(.2333f * (c->difficulty - 5)) / c->slow,
                 a / (a + b)};
}

static float retention(Curve v, float days, float *fast) {
  *fast = power(1 + v.fast_rate * days, -v.fast_decay);
  float slow = power(1 + v.slow_rate * days, -.0801f);
  return slow + v.fast_weight * (*fast - slow);
}

// Find the first minute at which predicted recall falls to 90%.
static uint32_t interval(const Card *c) {
  Curve v = curve(c);
  uint32_t lo = 10, hi = 3650 * 1440;
  while (hi - lo > 1) {
    uint32_t mid = (lo + hi) / 2;
    float fast;
    if (retention(v, mid / 1440.f, &fast) > .90f)
      lo = mid;
    else
      hi = mid;
  }
  return hi * 60;
}

static void update(Card *c, uint32_t now, bool good) {
  if (!c->last) {
    c->slow = good ? 3.9221f : .1104f;
    c->fast = .8f * c->slow;
    c->difficulty = 7.1686f - exponential(good ? 1.2914f : 0);
  } else {
    float days = now > c->last ? (now - c->last) / 86400.f : 0;
    float fast, r = retention(curve(c), days, &fast);
    float a = c->slow, b = c->fast, d = c->difficulty;
    if (good) {
      a *= 1 + exponential(.4795f) * (11 - d) *
                   (exponential((1 - r) * 1.3826f) - 1);
      b *= 1 + exponential(-.1793f) * (11 - d) * power(b, -.6707f) *
                   (exponential((1 - fast) * 3.8668f) - 1);
    } else {
      a = bound(.7024f * (power(a + 1, .5999f) - 1) *
                    exponential((1 - r) * .8146f),
                0, a);
      b = bound(.4416f * (power(b + 1, .0934f) - 1) *
                    exponential((1 - fast) * 1.8631f),
                0, b);
      if (b > .8f * a)
        b = .8f * a;
      d += 2 * 3.6807f * (10 - d) / 9 * (r + .1f);
    }
    c->difficulty =
        bound(.01f * (7.1686f - exponential(1.9371f)) + .99f * d, 1, 10);
    c->slow = bound(a, .001f, 36500);
    c->fast = bound(b, .001f, 36500);
  }
  c->last = now;
}

void copied(Card *c, uint32_t now) {
  if (c->stage == UNSEEN || c->stage == RELEARN) {
    c->stage = FIRST_RECALL;
    c->due = now + 60;
  }
}

void recall(Card *c, uint32_t now, bool correct) {
  if (c->stage == UNSEEN || c->stage == RELEARN || now < c->due)
    return;
  update(c, now, correct);
  if (!correct) {
    c->stage = RELEARN;
    c->due = now;
  } else if (c->stage == FIRST_RECALL) {
    c->stage = SECOND_RECALL;
    c->due = now + 600;
  } else {
    c->stage = REVIEW;
    c->due = now + interval(c);
  }
}

Summary empty_summary(void) { return (Summary){UINT32_MAX, -1, -1}; }
void consider_card(Summary *summary, int index, Card card) {
  if (!card.stage) {
    if (summary->fresh < 0)
      summary->fresh = index;
  } else if (card.due < summary->due) {
    summary->due = card.due;
    summary->review = index;
  }
}
void merge_summary(Summary *summary, Summary block) {
  if (summary->fresh < 0)
    summary->fresh = block.fresh;
  if (block.due < summary->due) {
    summary->due = block.due;
    summary->review = block.review;
  }
}
int next_card(Summary summary, uint32_t now, bool allow_new) {
  if (summary.review >= 0 && summary.due <= now)
    return summary.review;
  return allow_new ? summary.fresh : -1;
}

#define EPOCH 1577836800u // 2020. The top two minute bits live in state.
static uint8_t encode(float x, float start) {
  int i = 0;
  while (i < 255 && x > start * 1.035f) {
    start *= 1.071f;
    i++;
  }
  return i;
}

static float decode(int i, float start) {
  while (i--)
    start *= 1.071f;
  return start;
}

Packed pack_card(Card c) {
  if (!c.stage)
    return (Packed){0};
  uint32_t m = (c.due - EPOCH + 59) / 60;
  return (Packed){{m, m >> 8, m >> 16},
                  encode(c.due - c.last, 60),
                  encode(c.slow, .001f),
                  encode(c.fast, .001f),
                  (c.stage - 1) |
                      ((int)((c.difficulty - 1) * 15 / 9 + .5f) << 2) |
                      ((m >> 24) << 6)};
}

Card unpack_card(Packed p) {
  if (!p.state && !p.due[0] && !p.due[1] && !p.due[2])
    return (Card){0};
  uint32_t due = EPOCH + 60u * (p.due[0] | p.due[1] << 8 | p.due[2] << 16 |
                                (p.state >> 6) << 24);
  return (Card){due,
                due - (uint32_t)decode(p.elapsed, 60),
                decode(p.slow, .001f),
                decode(p.fast, .001f),
                1 + ((p.state >> 2) & 15) * .6f,
                1 + (p.state & 3)};
}

uint32_t preview_seconds(Card card, uint32_t now, bool good) {
  if (!card.stage)
    card.stage = FIRST_RECALL;
  recall(&card, now, good);
  if (!good)
    copied(&card, now);
  return card.due > now ? card.due - now : 0;
}

// Only remote queues use this layout. Keep the original grade byte, plus
// 24-bit answer time and an undo generation to disambiguate rapid regrades.
Packed remote_record(Packed previous, uint8_t grade, uint32_t ms) {
  uint16_t generation = previous.slow | (previous.fast << 8);
  if (!grade) {
    generation++;
    ms = 0;
  }
  return (Packed){.due = {grade, ms, ms >> 8},
                  .elapsed = ms >> 16,
                  .slow = generation,
                  .fast = generation >> 8};
}
