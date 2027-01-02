#include "scheduler.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

#define CARD_COUNT 100
static Summary summarize(const Card *deck) {
  Summary all = empty_summary();
  for (int start = 0; start < CARD_COUNT; start += 16) {
    Summary block = empty_summary();
    for (int i = start; i < start + 16 && i < CARD_COUNT; i++)
      consider_card(&block, i, deck[i]);
    merge_summary(&all, block);
  }
  return all;
}
int main(void) {
  Card fresh = {0};
  assert(preview_seconds(fresh, 123, true) == 600);
  assert(preview_seconds(fresh, 123, false) == 60);
  assert(!fresh.stage);
  Packed remote = remote_record((Packed){0}, 3, 90000);
  assert(remote.due[0] == 3 && remote.due[1] == 144 && remote.due[2] == 95 &&
         remote.elapsed == 1);
  remote = remote_record(remote, 0, 0);
  assert(!unpack_card(remote).stage && remote.slow == 1);
  assert(remote_record(remote, 1, 800).slow == 1);
  Card mixed[CARD_COUNT] = {0};
  mixed[65] = (Card){.stage = REVIEW, .due = 15};
  mixed[96] = (Card){.stage = REVIEW, .due = 10};
  mixed[98] = mixed[96];
  assert(next_card(summarize(mixed), 9, true) == 0);
  assert(next_card(summarize(mixed), 9, false) == -1);
  assert(next_card(summarize(mixed), 15, true) == 96);
  assert(next_card(empty_summary(), 15, true) == -1);

  Card deck[CARD_COUNT] = {0};
  uint32_t now = 1700000000;
  for (int i = 0; i < 3; i++) {
    assert(next_card(summarize(deck), now, true) == i);
    recall(deck + i, now, true);
    assert(deck[i].stage == UNSEEN);
    copied(deck + i, now + i);
  }
  assert(next_card(summarize(deck), now + 59, false) == -1);
  assert(next_card(summarize(deck), now + 59, true) == 3 &&
         deck[3].stage == UNSEEN);
  assert(summarize(deck).due == now + 60);
  Card *a = deck;
  recall(a, now + 59, true);
  assert(!a->last);
  assert(next_card(summarize(deck), now + 60, true) == 0);
  recall(a, now + 60, true);
  assert(a->stage == SECOND_RECALL && a->due == now + 660);
  assert(next_card(summarize(deck), now + 61, true) == 1);
  recall(deck + 1, now + 61, false);
  assert(deck[1].stage == RELEARN);
  Card restored[CARD_COUNT];
  memcpy(restored, deck, sizeof(deck));
  assert(next_card(summarize(restored), now + 62, true) == 1);
  copied(restored + 1, now + 62);
  assert(restored[1].stage == FIRST_RECALL && restored[1].due == now + 122);
  assert(next_card(summarize(restored), now + 62, true) == 2);
  recall(a, now + 660, true);
  // Reference values from the double-precision FSRS-7 equations.
  assert(a->stage == REVIEW && a->slow > 5.690f && a->slow < 5.692f);
  assert(a->fast > 32.23f && a->fast < 32.25f);
  assert(a->difficulty > 3.497f && a->difficulty < 3.499f);
  assert(a->due - now - 660 == 14504 * 60);
  uint32_t old_due = a->due;
  copied(a, now + 670);
  assert(a->due == old_due);
  recall(a, old_due, true);
  assert(a->due - old_due > 14504 * 60);
  for (int i = 0; i < 100; i++) {
    recall(a, a->due, false);
    assert(a->stage == RELEARN && a->slow >= .001f && a->fast >= .001f);
    copied(a, a->due);
  }
  for (int i = 0; i < CARD_COUNT; i++)
    copied(deck + i, now);
  assert(next_card(summarize(deck), now, true) == -1);
  Card sample = {.stage = FIRST_RECALL};
  recall(&sample, 1800000041, true);
  for (int i = 0; i < 12; i++) {
    Card saved = unpack_card(pack_card(sample));
    assert(saved.due >= sample.due && saved.due - sample.due < 60);
    assert(saved.stage == sample.stage && saved.slow > 0 && saved.fast > 0);
    recall(&saved, saved.due, true);
    sample = saved;
  }
  assert(unpack_card(pack_card((Card){0})).stage == UNSEEN);
  puts("Timed learning, review priority, saved state, lapses and FSRS-7 "
       "reference passed");
}
