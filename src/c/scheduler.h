#pragma once
#include <stdbool.h>
#include <stdint.h>

typedef enum { UNSEEN, FIRST_RECALL, SECOND_RECALL, REVIEW, RELEARN } Stage;
typedef struct {
  uint32_t due, last;
  float slow, fast, difficulty;
  uint32_t stage;
} Card;

// A block only needs its first unseen card and its earliest review.
typedef struct {
  uint32_t due;
  int16_t review, fresh;
} Summary;
Summary empty_summary(void);
void consider_card(Summary *summary, int index, Card card);
void merge_summary(Summary *summary, Summary block);
int next_card(Summary summary, uint32_t now, bool allow_new);
void copied(Card *card, uint32_t now);
void recall(Card *card, uint32_t now, bool correct);

// Minute-resolution due dates, logarithmic intervals and stability values.
typedef struct {
  uint8_t due[3], elapsed, slow, fast, state;
} Packed;
Packed pack_card(Card c);
Card unpack_card(Packed p);
uint32_t preview_seconds(Card card, uint32_t now, bool good);
Packed remote_record(Packed previous, uint8_t grade, uint32_t ms);
