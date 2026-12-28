#include "scheduler.h"
#include <pebble.h>

#define MINT PBL_IF_COLOR_ELSE(GColorMediumSpringGreen, GColorWhite)
#define GOLD PBL_IF_COLOR_ELSE(GColorRajah, GColorWhite)
#define PAGE 25
#define SLOTS 16
#define SEEDED_KEY 5
#define HIDDEN_KEY 4
#define SESSION_KEY 3
static const int limits[] = {5, 10, 20, 0};
#define OPTIONS ((int)(sizeof(limits) / sizeof(limits[0])))
static int option = 1;
// Bit 5 was unused in every previous settings layout.
#define SWAP_RATING_BIT 32
static bool swap_rating;
static ButtonId pass_button(void) {
  return swap_rating ? BUTTON_ID_SELECT : BUTTON_ID_UP;
}
static GFont unicode_font;
static bool use_unicode;
static GFont card_font(void) {
  return use_unicode ? unicode_font
                     : fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD);
}
#define REMINDER_KEY 1
#define DECK_KEY 2
#define BANK(b) (1000 + 100 * (b))

typedef struct {
  int token, bank, count;
  char name[64];
  int total; // Positive for a 1.4 cache, negative byte cost for paged decks.
} Deck;
// Slot zero keeps the original metadata key and either legacy text bank.
static Deck library[SLOTS], incoming;
typedef struct {
  uint8_t id[2];
  Packed state;
} Entry;
#define RECORD_SIZE (sizeof(Entry) + 54)
_Static_assert(sizeof(Entry) == 9, "phone format");
static Entry cache[PAGE];
static char progress[32];
static int received, used, capacity, target = -1;
#define BANK_SIZE 530
static int metadata(int slot) { return slot ? 100 + slot : DECK_KEY; }

static void erase_bank(int bank) {
  for (int i = 0; i < PAGE; i++) {
    int key = BANK(bank) + i;
    if (persist_exists(key))
      persist_delete(key);
  }
  persist_delete(BANK(bank) + 60);
}

// Large decks use a separate key range so an existing phone deck stays
// usable until its full copy has been committed.
#define BLOCK 16
#define TEXT_KEY(bank, i) (10000 + (bank) * 10000 + (i) / 4)
#define GRADE_KEY(bank, i) (16000 + (bank) * 10000 + (i) / BLOCK)
#define PAIR_SIZE 992
// The first segment retains the original key for existing decks.
static int segment(int bank, int i, int part) {
  return part ? 200000 + bank * 100000 + (i / 4) * 16 + part
              : TEXT_KEY(bank, i);
}
#define IMAGE_KEY(bank, part) (3000000 + (bank) * 100000 + (part))
static int media_size, media_received;
static void clear_blocks(int bank) {
  for (int part = 0; persist_exists(IMAGE_KEY(bank, part)); part++)
    persist_delete(IMAGE_KEY(bank, part));
  for (int i = 0; persist_exists(TEXT_KEY(bank, i)); i += 4)
    for (int part = 0; part < 16 && persist_exists(segment(bank, i, part));
         part++)
      persist_delete(segment(bank, i, part));
  for (int i = 0; persist_exists(GRADE_KEY(bank, i)); i += BLOCK)
    persist_delete(GRADE_KEY(bank, i));
}
// One bit per card, stored in independent pages so hiding only writes one page.
#define MASK_BYTES ((20000 + 7) / 8)
#define MASK_KEY(bank, page) (5000000 + (bank) * 16 + (page))
static uint8_t hidden[MASK_BYTES], skipped[MASK_BYTES];
static int hidden_count;
static int mask_size(int bank) {
  int size = 0;
  for (int page = 0; page * 256 < MASK_BYTES; page++) {
    int n = persist_get_size(MASK_KEY(bank, page));
    if (n > 0)
      size += n;
  }
  return size;
}
static bool clear_mask(int bank) {
  bool ok = true;
  for (int page = 0; page * 256 < MASK_BYTES; page++) {
    int k = MASK_KEY(bank, page);
    if (persist_exists(k) && persist_delete(k) < 0)
      ok = false;
  }
  return ok;
}
static int deck_size(Deck *d) {
  if (!d->count)
    return 0;
  int extra = mask_size(d->bank);
  if (d->total < 0)
    return (int)sizeof(Deck) + extra - d->total;
  if (d->total)
    return sizeof(Deck) + extra + d->count * RECORD_SIZE;
  int reserved = d->count * (int)sizeof(Packed);
  int saved = persist_get_size(BANK(d->bank) + 60);
  int size = sizeof(Deck) + (saved > reserved ? saved : reserved);
  for (int j = 0; j < d->count; j++)
    size += persist_get_size(BANK(d->bank) + j);
  return size + extra;
}
static int available(void) {
  int budget = (int)persist_get_max_size() - 20 - 4 * SLOTS;
  for (int i = 0; i < SLOTS; i++)
    budget -= deck_size(&library[i]);
  for (int k = 10; k < 26; k++)
    if (persist_exists(k))
      budget -= persist_get_size(k);
  return budget > 0 ? budget : 0;
}
static const char *names[] = {"French", "Spanish", "Italian", "Capitals",
                              "Recall guide", "Flags"};
#define FLAGS_TOKEN (2147483647 - 5)
static bool seed_deck(int source, int slot, int n);
static Window *window;
static Layer *root;
static enum {
  MENU,
  QUESTION,
  ANSWER,
  REST,
  HELP,
  ACTIONS,
  CONFIRM_HIDE,
  CONFIRM_RESTORE
} mode,
    previous;
static int action;
static int deck, index_now, left, minute = -1;
static Card cards[PAGE];
static char pair[PAIR_SIZE], *answer, rendered[PAIR_SIZE];
static Layer *scroll_layer;
static int paused_offset;
static bool rating;
static int question_offset, answer_offset;
static int offset_y, travel, text_height;
static GBitmap *picture;
static int picture_top, caption_top;
typedef struct {
  int bank, offset, page, len;
  ResHandle resource;
  uint8_t data[256];
} ImageReader;
static int read_pixel_byte(ImageReader *r) {
  if (r->offset / 256 != r->page) {
    r->page = r->offset / 256;
    if (r->resource) {
      int start = r->page * 256;
      int left = (int)resource_size(r->resource) - start;
      r->len = left > 0 ? (int)resource_load_byte_range(
          r->resource, start, r->data, left < 256 ? left : 256) : 0;
    } else {
      r->len = persist_read_data(IMAGE_KEY(r->bank, r->page), r->data, 256);
    }
  }
  int at = r->offset++ % 256;
  return at < r->len ? r->data[at] : -1;
}
static const char *notice;

// An audio reference precedes the optional picture reference and plain text.
static int voice_offset(const char *side) {
  if (!side || *side != 2) return -1;
  int offset = 0;
  const char *p = side + 1;
  while (*p >= '0' && *p <= '9' && p - side <= 7)
    offset = offset * 10 + *p++ - '0';
  return p > side + 1 && *p == ';' ? offset : -1;
}
static const char *caption(const char *side) {
  return voice_offset(side) >= 0 ? strchr(side, ';') + 1 : side;
}

#ifdef PBL_SPEAKER
#include "voice.h"
static struct {
  ImageReader reader;
  VoiceDecoder decoder;
  AppTimer *timer;
  int left, sent, size, stalls;
  bool owned;
  int8_t pcm[320];
} voice;

static void stop_voice(void) {
  if (voice.timer) app_timer_cancel(voice.timer);
  voice.timer = NULL;
  if (voice.owned) {
    voice.owned = false;
    speaker_set_finish_callback(NULL, NULL);
    speaker_stop();
  }
}
static void voice_finished(SpeakerFinishReason reason, void *context) {
  voice.owned = false;
  stop_voice();
}
static void pump_voice(void *context) {
  voice.timer = NULL;
  // Bound work per callback. Keep any samples the speaker couldn't accept.
  for (int block = 0; block < 2; block++) {
    if (voice.sent == voice.size) {
      if (!voice.left) {
        speaker_stream_close();
        return;
      }
      voice.sent = voice.size = 0;
      while (voice.left && voice.size < (int)sizeof(voice.pcm)) {
        int byte = read_pixel_byte(&voice.reader);
        if (byte < 0) goto fail;
        voice.pcm[voice.size++] = voice_sample(&voice.decoder, byte & 15);
        if (--voice.left) {
          voice.pcm[voice.size++] = voice_sample(&voice.decoder, byte >> 4);
          voice.left--;
        }
      }
    }
    int n = speaker_stream_write(voice.pcm + voice.sent, voice.size - voice.sent);
    if (!n) {
      if (++voice.stalls > 100) goto fail;
      break;
    }
    voice.stalls = 0;
    voice.sent += n;
    if (voice.sent < voice.size) break;
    if (!voice.left) {
      speaker_stream_close();
      return;
    }
  }
  voice.timer = app_timer_register(10, pump_voice, NULL);
  if (voice.timer) return;
fail:
  stop_voice();
  notice = "Audio unavailable";
  layer_mark_dirty(root);
}
static void play_voice(const char *side) {
  int offset = voice_offset(side);
  if (offset < 0) return;
  stop_voice();
  if (speaker_is_muted()) {
    notice = "Speaker muted";
    return;
  }
  memset(&voice, 0, sizeof(voice));
  voice.reader.bank = library[deck].bank;
  voice.reader.offset = offset;
  voice.reader.page = -1;
  int lo = read_pixel_byte(&voice.reader);
  int hi = read_pixel_byte(&voice.reader);
  voice.left = lo + 256 * hi;
  if (lo < 0 || hi < 0 || voice.left < 1 || voice.left > 40000 ||
      !speaker_stream_open(SpeakerPcmFormat_8kHz_8bit, 65)) {
    notice = "Audio unavailable";
    return;
  }
  voice.owned = true;
  speaker_set_finish_callback(voice_finished, NULL);
  pump_voice(NULL);
}
static bool can_replay(void) {
  return voice_offset(previous == QUESTION ? pair : answer) >= 0;
}
#else
static void stop_voice(void) {}
static void play_voice(const char *side) {}
static bool can_replay(void) { return false; }
#endif

// Only the visible side needs a decoded bitmap. Its text stores an offset
// into the deck's shared image data, so repeated pictures cost space once.
static void load_picture(int bank, const char *side) {
  side = caption(side);
  if (side[0] != 1)
    return;
  int offset = 0;
  const char *end = side + 1;
  while (*end >= '0' && *end <= '9' && end - side <= 8)
    offset = offset * 10 + *end++ - '0';
  if (*end != ';')
    return;
  ImageReader r = {.bank = bank, .offset = offset, .page = -1};
  // Bundled pictures share the importer format without consuming deck storage.
  if (library[deck].token == FLAGS_TOKEN && offset < 100) {
    r.resource = resource_get_handle(RESOURCE_ID_FLAGS);
    int index = offset + PBL_IF_COLOR_ELSE(0, 100);
    if (resource_load_byte_range(r.resource, index * 4, (uint8_t *)&r.offset, 4) != 4)
      return;
  }
  int w = read_pixel_byte(&r), h = read_pixel_byte(&r),
      color = read_pixel_byte(&r);
  if (w < 1 || h < 1 || w > 144 || h > 96 || color != PBL_IF_COLOR_ELSE(1, 0))
    return;
  picture = gbitmap_create_blank(
      GSize(w, h), PBL_IF_COLOR_ELSE(GBitmapFormat8Bit, GBitmapFormat1Bit));
  if (!picture)
    return;
  uint8_t *pixels = gbitmap_get_data(picture);
  int stride = gbitmap_get_bytes_per_row(picture);
  memset(pixels, 0, h * stride);
  int value = 0;
#ifdef PBL_COLOR
  int remaining = 0;
#endif
  for (int i = 0; i < w * h; i++) {
    int x = i % w, y = i / w;
#ifdef PBL_COLOR
    if (!remaining) {
      value = read_pixel_byte(&r);
      remaining = 1;
      if (value >= 128) {
        remaining = value & 127;
        value = read_pixel_byte(&r);
      }
      if (!remaining || value < 0 || value > 63)
        goto bad;
    }
    pixels[y * stride + x] = 0xc0 | value;
    remaining--;
#else
    if (i % 8 == 0)
      value = read_pixel_byte(&r);
    if (value < 0)
      goto bad;
    if (value & (1 << (i % 8)))
      pixels[y * stride + x / 8] |= 1 << (x % 8);
#endif
  }
  return;
bad:
  gbitmap_destroy(picture);
  picture = NULL;
}
static void reset_scroll(void) {
  stop_voice();
  if (picture) {
    gbitmap_destroy(picture);
    picture = NULL;
  }
  offset_y = travel = 0;
  layer_set_hidden(scroll_layer, true);
}
#include "typography.h"
static void draw_scroll(Layer *layer, GContext *ctx) {
  GRect box = layer_get_bounds(layer);
  if (picture) {
    GRect dest = gbitmap_get_bounds(picture);
    dest.origin =
        GPoint((box.size.w - dest.size.w) / 2, picture_top - offset_y);
    graphics_context_set_compositing_mode(
        ctx, PBL_IF_COLOR_ELSE(GCompOpSet, GCompOpAssign));
    graphics_draw_bitmap_in_rect(ctx, picture, dest);
    if (!*rendered)
      return;
  }
  if (vector_text && draw_card_text(layer, ctx))
    return;
  box.origin.y = caption_top - offset_y;
  box.size.h = text_height + 8;
  graphics_context_set_text_color(ctx, GColorWhite);
  graphics_draw_text(ctx, rendered, card_font(), box, GTextOverflowModeWordWrap,
                     travel ? GTextAlignmentLeft : GTextAlignmentCenter, NULL);
}
static void read_pair(int bank, int index) {
  // A pair may cross storage segments, including in the middle of UTF-8.
  int skip = 2 * (index % 4), ends = 0, len = 0;
  for (int part = 0; part < 16; part++) {
    char buf[256];
    int bytes = persist_read_data(segment(bank, index, part), buf, sizeof(buf));
    if (bytes <= 0)
      break;
    for (int j = 0; j < bytes; j++) {
      if (skip) {
        if (!buf[j])
          skip--;
        continue;
      }
      if (len >= PAIR_SIZE)
        goto bad;
      pair[len++] = buf[j];
      if (!buf[j] && ++ends == 2)
        return;
    }
  }
bad:
  memcpy(pair, "Read error\0Try again", sizeof("Read error\0Try again"));
}
static AppTimer *timer;

static Deck *current(void) { return &library[deck]; }
static int count(void) { return current()->count; }
static bool legacy_cache(void) { return current()->total > 0; }
static bool paged(void) { return current()->total < 0; }
static bool suppressed(int i) {
  return (hidden[i / 8] | skipped[i / 8]) & (1 << (i % 8));
}
static void load_hidden(void) {
  memset(hidden, 0, sizeof(hidden));
  hidden_count = 0;
  int bytes = (count() + 7) / 8;
  for (int pos = 0; pos < bytes; pos += 256)
    persist_read_data(MASK_KEY(current()->bank, pos / 256), hidden + pos,
                      bytes - pos > 256 ? 256 : bytes - pos);
  for (int i = 0; i < count(); i++)
    if (hidden[i / 8] & (1 << (i % 8)))
      hidden_count++;
}
static bool hide_current(void) {
  int byte = index_now / 8, pos = byte / 256 * 256,
      size = ((count() + 7) / 8 - pos > 256 ? 256 : (count() + 7) / 8 - pos);
  uint8_t bit = 1 << (index_now % 8);
  hidden[byte] |= bit;
  if (persist_write_data(MASK_KEY(current()->bank, pos / 256), hidden + pos,
                         size) != size) {
    hidden[byte] &= ~bit;
    return false;
  }
  hidden_count++;
  return true;
}
static Summary *blocks;
static Card active;
static int block_size(int i, int n) { return n - i < BLOCK ? n - i : BLOCK; }
static void summarize(int i, Packed *states) {
  Summary *b = &blocks[i / BLOCK];
  *b = empty_summary();
  for (int j = 0; j < block_size(i, count()); j++)
    if (!suppressed(i + j))
      consider_card(b, i + j, unpack_card(states[j]));
}
static Summary deck_summary(void) {
  Summary result = empty_summary();
  if (paged()) {
    for (int i = 0; i < count(); i += BLOCK)
      merge_summary(&result, blocks[i / BLOCK]);
  } else {
    for (int i = 0; i < count(); i++)
      if (!suppressed(i))
        consider_card(&result, i, cards[i]);
  }
  return result;
}
static int pick_card(bool allow_new) {
  return next_card(deck_summary(), time(NULL), allow_new);
}
static int card_id(int i) { return cache[i].id[0] + 256 * cache[i].id[1]; }
static bool visible(int id) {
  if (library[id].count)
    return true;
  if (id != 0)
    return false;
  for (int i = 1; i < SLOTS; i++)
    if (library[i].count)
      return false;
  return true; // Show import instructions when the library is empty.
}
static const char *menu_title(int i) {
  return library[i].count ? library[i].name : "Import";
}

static int adjacent(int step) {
  int id = deck;
  do {
    id = (id + step + SLOTS) % SLOTS;
  } while (!visible(id));
  return id;
}
static int legacy_grades_key(void) { return BANK(current()->bank) + 60; }
static int page_size(void) { return count() * sizeof(Packed); }
static void load(void) {
  memset(cards, 0, sizeof(cards));
  if (paged()) {
    for (int i = 0; i < count(); i += BLOCK) {
      Packed states[BLOCK] = {0};
      persist_read_data(GRADE_KEY(current()->bank, i), states, sizeof(states));
      summarize(i, states);
    }
    return;
  }
  if (legacy_cache()) {
    for (int i = 0; i < count(); i++) {
      persist_read_data(BANK(current()->bank) + i, &cache[i], sizeof(Entry));
      cards[i] = unpack_card(cache[i].state);
    }
  } else {
    Packed p[PAGE] = {0};
    if (persist_read_data(legacy_grades_key(), p, sizeof(p)) >= page_size())
      for (int j = 0; j < count(); j++)
        cards[j] = unpack_card(p[j]);
  }
}

static void changed(int page);
static bool save(void) {
  if (paged()) {
    int i = index_now / BLOCK * BLOCK, k = GRADE_KEY(current()->bank, i);
    Packed states[BLOCK] = {0};
    int bytes = block_size(i, count()) * sizeof(Packed);
    if (persist_read_data(k, states, sizeof(states)) != bytes)
      return false;
    states[index_now - i] = pack_card(active);
    if (persist_write_data(k, states, bytes) != bytes)
      return false;
    summarize(i, states);
    changed(i / BLOCK);
    return true;
  }
  if (legacy_cache()) {
    uint8_t record[RECORD_SIZE] = {0};
    Entry next = cache[index_now];
    next.state = pack_card(cards[index_now]);
    memcpy(record, &next, sizeof(next));
    memcpy(record + sizeof(next), pair, 54);
    if (persist_write_data(BANK(current()->bank) + index_now, record,
                           sizeof(record)) != sizeof(record))
      return false;
    cache[index_now] = next;
    return true;
  }
  Packed p[PAGE];
  for (int i = 0; i < count(); i++)
    p[i] = pack_card(cards[i]);
  return persist_write_data(legacy_grades_key(), p, page_size()) == page_size();
}

static void choose(void);
static uint32_t earliest(void) { return deck_summary().due; }
static bool more(void) { return pick_card(true) >= 0; }
static void refresh(void *unused) {
  timer = NULL;
  if (mode == REST)
    choose();
}

// The guide follows the installed controls, including after an upgrade.
// Its grades and hidden cards still use the same storage as any other deck.
#define GUIDE_TOKEN (2147483647 - 4)
static bool guide_pair(int index) {
  if (current()->token != GUIDE_TOKEN || count() != 8 ||
      strcmp(current()->name, names[4]))
    return false;
  ResHandle r = resource_get_handle(RESOURCE_ID_CARDS);
  uint16_t bounds[2];
  if (resource_load_byte_range(r, (400 + (swap_rating ? 8 : 0) + index) * 2,
                               (uint8_t *)bounds,
                               sizeof(bounds)) != sizeof(bounds))
    return false;
  int len = bounds[1] - bounds[0];
  return len > 0 && len <= (int)sizeof(pair) &&
         resource_load_byte_range(r, bounds[0], (uint8_t *)pair, len) ==
             (size_t)len;
}
static void choose(void) {
  question_offset = answer_offset = 0;
  rating = false;
  reset_scroll();
  if (timer) {
    app_timer_cancel(timer);
    timer = NULL;
  }
  index_now = pick_card(!limits[option] || left > 0);
  if (index_now < 0) {
    mode = REST;
    uint32_t wait = earliest() - time(NULL);
    timer = app_timer_register(wait > 120 ? 60000 : 1000, refresh, NULL);
  } else {
    mode = QUESTION;
    memset(pair, 0, sizeof(pair));
    if (paged()) {

      Packed states[BLOCK] = {0};
      if (!guide_pair(index_now))
        read_pair(current()->bank, index_now);
      persist_read_data(GRADE_KEY(current()->bank, index_now), states,
                        sizeof(states));
      active = unpack_card(states[index_now % BLOCK]);
    } else {
      persist_read_data(BANK(current()->bank) + index_now, pair, sizeof(pair));
      if (legacy_cache())
        memmove(pair, pair + sizeof(Entry), 54);
    }
    answer = pair + strlen(pair) + 1;
    load_picture(current()->bank, pair);
    play_voice(pair);
  }
  layer_mark_dirty(root);
}

static bool schedule(int at) {
  wakeup_cancel_all();
  if (at < 0)
    return true;
  time_t next = clock_to_timestamp(TODAY, at / 60, at % 60);
  return wakeup_schedule(next, 0, false) >= 0;
}

static void wake(WakeupId id, int32_t cookie) {
  vibes_double_pulse();
  notice = schedule(minute) ? "Practice time" : "Alarm failed";
  layer_mark_dirty(root);
}

static void grade(bool good) {
  Card *c = paged() ? &active : cards + index_now;
  uint32_t now = time(NULL);
  if (!c->stage) {
    if (left > 0)
      left--;
    c->stage = FIRST_RECALL;
  }
  recall(c, now, good);
  if (!good) {
    copied(c, now);
    vibes_short_pulse();
  }
  if (!save()) {
    notice = "Save failed";
    load();
    choose();
    return;
  }
  notice = NULL;
  choose();
}

static void close_actions(void) {
  mode = previous;
  if (mode == REST)
    choose();
  else {
    offset_y = paused_offset;
    load_picture(current()->bank, mode == ANSWER ? answer : pair);
  }
}
static void card_action(ButtonId b, int step) {
  if (b == BUTTON_ID_BACK) {
    close_actions();
    return;
  }
  if (mode == ACTIONS) {
    int n = 3 + !!hidden_count + can_replay();
    if (b != BUTTON_ID_SELECT) {
      action = (action + step + n) % n;
      return;
    }
    if (can_replay() && action == n - 1) {
      close_actions();
      play_voice(mode == QUESTION ? pair : answer);
      return;
    }
    if (action == 0) {
      close_actions();
      rating = true;
      return;
    }
    if (action >= 2) {
      mode = action == 2 ? CONFIRM_HIDE : CONFIRM_RESTORE;
      return;
    }
    skipped[index_now / 8] |= 1 << (index_now % 8);
  } else if (b != BUTTON_ID_SELECT)
    return;
  else if (mode == CONFIRM_RESTORE) {
    bool ok = clear_mask(current()->bank);
    changed(-1);
    load_hidden();
    load();
    choose();
    if (!ok)
      notice = "Restore failed";
    return;
  } else if (!hide_current()) {
    close_actions();
    notice = "Hide failed";
    return;
  }
  if (mode == CONFIRM_HIDE)
    changed(index_now / BLOCK);
  if (paged()) {
    int i = index_now / BLOCK * BLOCK;
    Packed states[BLOCK] = {0};
    persist_read_data(GRADE_KEY(current()->bank, i), states, sizeof(states));
    summarize(i, states);
  }
  choose();
}
static void open_menu(void) {
  previous = mode;
  paused_offset = offset_y;
  reset_scroll();
  action = 0;
  mode = previous == REST ? CONFIRM_RESTORE : ACTIONS;
}
static void flip_side(void) {
  if (mode == QUESTION)
    question_offset = offset_y;
  else
    answer_offset = offset_y;
  reset_scroll();
  rating = false;
  mode = mode == QUESTION ? ANSWER : QUESTION;
  offset_y = mode == QUESTION ? question_offset : answer_offset;
  load_picture(current()->bank, mode == QUESTION ? pair : answer);
  play_voice(mode == QUESTION ? pair : answer);
}

static bool can_rate(void) { return rating || (mode == ANSWER && !travel); }
static void click(ClickRecognizerRef ref, void *context) {
  ButtonId b = click_recognizer_get_button_id(ref);
  int step = b == BUTTON_ID_UP ? -1 : 1;
  bool select = b == BUTTON_ID_SELECT;
  notice = NULL;
  if (mode == ACTIONS || mode == CONFIRM_HIDE || mode == CONFIRM_RESTORE) {
    card_action(b, step);
  } else if (b == BUTTON_ID_UP && mode == REST && hidden_count) {
    open_menu();
  } else if (b == BUTTON_ID_BACK) {
    reset_scroll();
    if (mode == MENU) {
      window_stack_pop(true);
      return;
    }
    mode = MENU;
  } else if (mode == MENU) {
    if (!select)
      deck = adjacent(step);
    else if (!count())
      mode = HELP;
    else {
      free(blocks);
      blocks = NULL;
      if (paged()) {
        blocks = calloc((count() + BLOCK - 1) / BLOCK, sizeof(Summary));
        if (!blocks) {
          notice = "Low memory";
          layer_mark_dirty(root);
          return;
        }
      }
      memset(skipped, 0, sizeof(skipped));
      load_hidden();
      load();
      left = limits[option];
      choose();
    }
  } else if (mode == QUESTION || mode == ANSWER) {
    if (can_rate()) {
      if (b == pass_button() || b == BUTTON_ID_DOWN)
        grade(b == pass_button());
      else if (mode == QUESTION)
        rating = false;
      else
        flip_side();
    } else if (mode == QUESTION && (select || !travel)) {
      flip_side();
    } else if (select) {
      rating = true;
    } else {
      int stride = layer_get_bounds(scroll_layer).size.h - 18;
      offset_y += stride * step;
      if (offset_y < 0)
        offset_y = 0;
      if (offset_y > travel)
        offset_y = travel;
      layer_mark_dirty(scroll_layer);
    }
  } else if (mode == REST && select) {
    if (!more())
      mode = MENU;
    else {
      left = limits[option];
      choose();
    }
  }
  layer_mark_dirty(root);
}

static void held(ClickRecognizerRef ref, void *context) {
  if (mode != QUESTION && mode != ANSWER)
    return;
  open_menu();
  layer_mark_dirty(root);
}
static void clicks(void *context) {
  window_long_click_subscribe(BUTTON_ID_SELECT, 500, held, NULL);
  for (int i = 0; i < 4; i++)
    window_single_click_subscribe(i, click);
}

static void label(GContext *ctx, const char *text, const char *font, int mid,
                  int width, GColor color) {
  GRect b = layer_get_bounds(root);
  GFont f = fonts_get_system_font(font);
  GRect box = GRect((b.size.w - width) / 2, 0, width, 200);
  GSize s = graphics_text_layout_get_content_size(
      text, f, box, GTextOverflowModeWordWrap, GTextAlignmentCenter);
  box.origin.y = mid - s.h / 2 - 3;
  graphics_context_set_text_color(ctx, color);
  graphics_draw_text(ctx, text, f, box, GTextOverflowModeWordWrap,
                     GTextAlignmentCenter, NULL);
}

#define SMALL FONT_KEY_GOTHIC_18_BOLD
#define BIG FONT_KEY_GOTHIC_28_BOLD
#define MED FONT_KEY_GOTHIC_24_BOLD
// Pebble looks up glyphs one code point at a time. Use the system font's
// combined glyph at layout time without rewriting the deck or its title.
static const char *display_text(const char *src, char *out) {
  const char *letters = "cCaAeEiIoOuUyYaAeEiIoOuUaAeEiIoOuUaAeEiIoOuUyY";
  const char *marks = "\xa7\x81\x80\x82\x88";
  const char *glyphs[] = {"çÇ", "áÁéÉíÍóÓúÚýÝ", "àÀèÈìÌòÒùÙ", "âÂêÊîÎôÔûÛ",
                          "äÄëËïÏöÖüÜÿŸ"};
  const int lengths[] = {2, 12, 10, 10, 12};
  char *dst = out;
  while (*src) {
    if ((unsigned char)src[1] == 0xcc && src[2]) {
      int offset = 0;
      for (int k = 0; k < 5; k++) {
        if (marks[k] == src[2]) {
          for (int j = 0; j < lengths[k]; j++)
            if (letters[offset + j] == *src) {
              *dst++ = glyphs[k][2 * j];
              *dst++ = glyphs[k][2 * j + 1];
              src += 3;
              goto next;
            }
        }
        offset += lengths[k];
      }
    }
    *dst++ = *src++;
  next:;
  }
  *dst = 0;
  return out;
}
// A solid thumb with a separate cuff. Mirror vertically for Again.
static void thumb(GContext *ctx, int x, int y, bool up) {
  if (study_thumb(ctx, x, y, up))
    return;
  static const uint16_t rows[] = {
      0x0180, 0x03c0, 0x03c0, 0x03c0, 0x0780, 0x0f80, 0x1ffe, 0xdfff,
      0xdfff, 0xdffe, 0xdfff, 0xdffe, 0xdffc, 0xdffe, 0xcffc, 0x07f8};
  graphics_context_set_stroke_color(ctx, up ? MINT : GOLD);
  for (int i = 0; i < 16; i++)
    for (int j = 0; j < 16; j++)
      if (rows[i] & (0x8000 >> j))
        graphics_draw_pixel(ctx, GPoint(x + j - 8, y + (up ? i : 15 - i) - 8));
}
static void scroll_arrow(GContext *ctx, int x, int y, int dir, bool available) {
  graphics_context_set_stroke_color(
      ctx, available ? MINT : PBL_IF_COLOR_ELSE(GColorDarkGray, GColorWhite));
  graphics_context_set_stroke_width(ctx, available ? 3 : 1);
  GPoint tip = GPoint(x, y + dir * 6);
  graphics_draw_line(ctx, GPoint(x - 6, y), tip);
  graphics_draw_line(ctx, GPoint(x + 6, y), tip);
  graphics_draw_line(ctx, GPoint(x, y - dir * 6), tip);
  graphics_context_set_stroke_width(ctx, 1);
}
static void return_arrow(GContext *ctx, int x, int y) {
  graphics_context_set_stroke_color(ctx, GColorWhite);
  graphics_context_set_stroke_width(ctx, 2);
  graphics_draw_line(ctx, GPoint(x + 6, y - 5), GPoint(x + 6, y + 2));
  graphics_draw_line(ctx, GPoint(x + 6, y + 2), GPoint(x - 6, y + 2));
  graphics_draw_line(ctx, GPoint(x - 6, y + 2), GPoint(x - 2, y - 2));
  graphics_draw_line(ctx, GPoint(x - 6, y + 2), GPoint(x - 2, y + 6));
  graphics_context_set_stroke_width(ctx, 1);
}
static void draw(Layer *layer, GContext *ctx) {
  GRect bounds = layer_get_bounds(layer);
  int w = bounds.size.w, h = bounds.size.h, y = h / 2,
      wide = w - PBL_IF_ROUND_ELSE(30, 8);
  graphics_context_set_fill_color(ctx, GColorBlack);
  graphics_fill_rect(ctx, bounds, 0, GCornerNone);
  char top[44], middle[48], bottom[48];
  const char *main = middle, *foot = bottom;
  GColor accent = mode == ANSWER ? GOLD : MINT;
  if (mode == ACTIONS) {
    const char *items[5] = {"Rate", "Skip for now", "Hide forever",
                            "Restore hidden"};
    int n = 3 + !!hidden_count;
    if (can_replay())
      items[n++] = "Replay audio";
    label(ctx, "Card menu", w >= 200 ? MED : SMALL, h / 6, wide, MINT);
    for (int i = 0; i < n; i++) {
      int mid = y + (2 * i - n + 1) * h / 12 + h / 16;
      if (i == action) {
        graphics_context_set_fill_color(ctx, MINT);
        graphics_fill_rect(ctx, GRect(0, mid - h / 13, w, 2 * (h / 13)), 0,
                           GCornerNone);
      }
      label(ctx, items[i], w >= 200 ? MED : SMALL, mid, wide,
            i == action ? GColorBlack : GColorWhite);
    }
    return;
  } else if (mode == CONFIRM_HIDE || mode == CONFIRM_RESTORE) {
    bool hide = mode == CONFIRM_HIDE;
    snprintf(middle, sizeof(middle), "Restore %d hidden?", hidden_count);
    label(ctx, hide ? "Hide forever?" : middle, MED, y - h / 6, wide, GOLD);
    label(ctx, hide ? "Select to hide" : "Select to restore", SMALL, y + h / 12,
          wide, GColorWhite);
    label(ctx, "Back to cancel", SMALL, y + h / 4, wide, GColorWhite);
    return;
  }
  if (mode == MENU) {
    int position = 0, total = 0;
    for (int i = 0; i < SLOTS; i++)
      if (visible(i)) {
        total++;
        if (i <= deck)
          position++;
      }
    snprintf(top, sizeof(top), "RECALL   %d/%d", position, total);
    main = menu_title(deck);
    if (!count())
      foot = "From phone";
    else if (legacy_cache())
      snprintf(bottom, sizeof(bottom), "%d of %d cards", count(),
               current()->total);
    else
      snprintf(bottom, sizeof(bottom), "%d cards", count());
    graphics_context_set_stroke_color(ctx, MINT);
    graphics_context_set_stroke_width(ctx, 3);
    for (int d = -1; d <= 1; d += 2) {
      int v = y + d * h / 5;
      graphics_draw_line(ctx, GPoint(w / 2 - 6, v), GPoint(w / 2, v + 4 * d));
      graphics_draw_line(ctx, GPoint(w / 2 + 6, v), GPoint(w / 2, v + 4 * d));
    }
  } else if (mode == HELP) {
    strcpy(top, "IMPORT");
    main = "Open Recall settings on phone";
    foot = "Back to decks";
  } else if (mode == REST) {
    strcpy(top, "CAUGHT UP");
    if (earliest() == UINT32_MAX)
      main = more()                    ? "Session done"
             : hidden_count == count() ? "All hidden"
                                       : "No cards left";
    else {
      int s = (int)(earliest() - time(NULL));
      snprintf(middle, sizeof(middle), "Next in %d%s",
               s < 60      ? (s < 0 ? 0 : s)
               : s < 3600  ? s / 60
               : s < 86400 ? s / 3600
                           : s / 86400,
               s < 60      ? "s"
               : s < 3600  ? "m"
               : s < 86400 ? "h"
                           : "d");
    }
    if (hidden_count)
      strcpy(top, "Up to restore");
    foot = more() ? "Select more" : "Back to decks";
  } else {
    snprintf(top, sizeof(top), "%s  %d/%d",
             rating           ? "Rate"
             : mode == ANSWER ? "Answer"
                              : "Card",
             legacy_cache() ? card_id(index_now) + 1 : index_now + 1,
             legacy_cache() ? current()->total : count());
    main = caption(mode == ANSWER ? answer : pair);
    if (!*main)
      main = "Audio";
    if (main[0] == 1) {
      const char *caption = strchr(main, ';');
      main = caption ? caption + 1 : "";
      if (!picture && !*main)
        main = "Image unavailable";
    }
    foot = w >= 200 ? "Any right button flips" : "Tap to flip";
  }
  bool studying = mode == QUESTION || mode == ANSWER;
  if (studying)
    wide = w - PBL_IF_ROUND_ELSE(82, 40);
  if (studying)
    study_progress(ctx, w, h, accent);
  int margin = h / 7;
  label(ctx, notice ? notice : top, studying ? SMALL : (w >= 200 ? MED : SMALL),
        margin, w * 3 / 4, accent);

  main = display_text(main, rendered);
  // Use the same full character set for every non-ASCII card and deck title.
  use_unicode = false;
  for (const unsigned char *c = (const unsigned char *)main; *c; c++) {
    if (*c < 128)
      continue;
    if (!unicode_font)
      unicode_font = fonts_load_custom_font(
          resource_get_handle(RESOURCE_ID_FONT_UNICODE_18));
    use_unicode = unicode_font != NULL;
    break;
  }
  const char *font = BIG;
  if (graphics_text_layout_get_content_size(
          main, fonts_get_system_font(font), GRect(0, 0, wide, 200),
          GTextOverflowModeWordWrap, GTextAlignmentCenter)
          .h > 62)
    font = MED;
  if (graphics_text_layout_get_content_size(
          main, fonts_get_system_font(font), GRect(0, 0, wide, 200),
          GTextOverflowModeWordWrap, GTextAlignmentCenter)
          .h > 62)
    font = SMALL;
  if (w >= 200 && strlen(main) < 9 &&
      graphics_text_layout_get_content_size(
          main, fonts_get_system_font(FONT_KEY_BITHAM_42_BOLD),
          GRect(0, 0, wide, 200), GTextOverflowModeWordWrap,
          GTextAlignmentCenter)
              .h < 60)
    font = FONT_KEY_BITHAM_42_BOLD;
  bool scrolling = false;
  if (studying) {
    // Both reading fonts advance by 18 pixels. Keep full lines visible.
    int height = (h - 2 * margin - 28) / 18 * 18;
    if (picture && gbitmap_get_bounds(picture).size.w > wide)
      wide = gbitmap_get_bounds(picture).size.w;
    int x = (w - wide) / 2 - 5;
    if (x < 0)
      x = 0;
    GRect area = GRect(0, 0, wide, 30000);
    text_height = measure_card(main, wide, w);
    vector_text = text_height > 0;
    if (vector_text && !picture)
      x = (w - wide) / 2;
    if (!vector_text)
      text_height = graphics_text_layout_get_content_size(
                        main, card_font(), area, GTextOverflowModeWordWrap,
                        GTextAlignmentCenter)
                        .h;
    if (picture) {
      int ph = gbitmap_get_bounds(picture).size.h;
      int content = ph + (*main ? text_height + (vector_text ? 3 : 6) : 0);
      picture_top = content < height ? (height - content) / 2 : 0;
      caption_top = picture_top + ph + 2;
      text_height = content;
    } else
      caption_top = text_height < height
                        ? (height - text_height) / 2 - (vector_text ? 0 : 2)
                        : 0;
    travel =
        text_height > height ? text_height - height + (vector_text ? 0 : 5) : 0;
    if (vector_text || picture || use_unicode || travel) {
      scrolling = true;
      layer_set_frame(scroll_layer, GRect(x, y - height / 2, wide, height));
      layer_set_hidden(scroll_layer, false);
      layer_mark_dirty(scroll_layer);
    } else {
      while (graphics_text_layout_get_content_size(
                 main, fonts_get_system_font(font), area,
                 GTextOverflowModeWordWrap, GTextAlignmentCenter)
                     .h > height &&
             strcmp(font, SMALL))
        font = !strcmp(font, BIG) ? MED : !strcmp(font, MED) ? SMALL : BIG;
    }
    int side = w - PBL_IF_ROUND_ELSE(27, 11);
    if (travel && !rating) {
      scroll_arrow(ctx, side, h / 4, -1, offset_y > 0);
      scroll_arrow(ctx, side, h - h / 4, 1, offset_y < travel);
      foot = mode == QUESTION ? "Select to flip" : "Select to rate";
    } else if (can_rate()) {
      bool middle = pass_button() == BUTTON_ID_SELECT;
      thumb(ctx, side, middle ? y : h / 4, true);
      return_arrow(ctx, side, middle ? h / 4 : y);
      thumb(ctx, side, h - h / 4, false);
      foot = middle ? (w >= 180 ? "Up for question" : "Up to return")
                    : (w >= 180 ? "Select for question" : "Select back");
    }
    if (travel && !rating) {
      int rail = h / 4, length = height * rail / (height + travel);
      if (length < 6)
        length = 6;
      graphics_context_set_fill_color(
          ctx, PBL_IF_COLOR_ELSE(GColorDarkGray, GColorWhite));
      graphics_fill_rect(ctx, GRect(w - 13, y - rail / 2, 2, rail), 0,
                         GCornerNone);
      graphics_context_set_fill_color(ctx, accent);
      graphics_fill_rect(
          ctx,
          GRect(w - 15, y - rail / 2 + (rail - length) * offset_y / travel, 6,
                length),
          2, GCornersAll);
    }
  }
  if (mode == MENU && use_unicode) {
    GRect box = GRect((w - wide) / 2, 0, wide, h / 3);
    GSize size = graphics_text_layout_get_content_size(
        main, unicode_font, box, GTextOverflowModeTrailingEllipsis,
        GTextAlignmentCenter);
    box.origin.y = y - (size.h > h / 3 ? h / 3 : size.h) / 2 - 3;
    graphics_context_set_text_color(ctx, GColorWhite);
    graphics_draw_text(ctx, main, unicode_font, box,
                       GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter,
                       NULL);
  } else if (mode == MENU &&
             graphics_text_layout_get_content_size(
                 main, fonts_get_system_font(font), GRect(0, 0, wide, 200),
                 GTextOverflowModeWordWrap, GTextAlignmentCenter)
                     .h > h / 3) {
    graphics_context_set_text_color(ctx, GColorWhite);
    graphics_draw_text(ctx, main, fonts_get_system_font(SMALL),
                       GRect((w - wide) / 2, y - h / 6 - 3, wide, h / 3),
                       GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter,
                       NULL);
  } else if (!scrolling)
    label(ctx, main, font, y, wide, GColorWhite);
  label(ctx, foot,
        studying ? SMALL
        : mode == MENU && legacy_cache()
            ? (w >= 200 ? SMALL : FONT_KEY_GOTHIC_14_BOLD)
            : (w >= 200 ? MED : SMALL),
        h - margin, w * 3 / 4, accent);
}

static void ack(int value, int token) {
  DictionaryIterator *out;
  if (value == -2 || value == -3) {
    notice = value == -3 ? "No space" : "Save failed";
    layer_mark_dirty(root);
  }
  if (app_message_outbox_begin(&out) != APP_MSG_OK)
    return;
  dict_write_int32(out, MESSAGE_KEY_Ack, value);
  dict_write_int32(out, MESSAGE_KEY_Token, token);
  app_message_outbox_send();
}

static void finish(const char *message);
#include "backup.h"

// The watch is authoritative, including after a phone change or an interrupted
// transfer.
static void inventory(int cursor) {
  if (cursor < 0 || cursor > SLOTS)
    return;
  while (cursor < SLOTS && !library[cursor].count)
    cursor++;
  DictionaryIterator *out;
  if (app_message_outbox_begin(&out) != APP_MSG_OK)
    return;
  dict_write_int32(out, MESSAGE_KEY_Index, cursor < SLOTS ? cursor + 1 : 0);
  if (cursor < SLOTS) {
    Deck *d = &library[cursor];
    dict_write_int32(out, MESSAGE_KEY_Token, d->token);
    dict_write_int32(out, MESSAGE_KEY_Count, d->count);
    dict_write_int32(out, MESSAGE_KEY_Size, deck_size(d));
    dict_write_int32(out, MESSAGE_KEY_Total, d->total > 0 ? d->total : 0);
    dict_write_cstring(out, MESSAGE_KEY_Title, d->name);
    if (d->total < 0)
      dict_write_int32(out, MESSAGE_KEY_Revision, version(cursor));
  } else {

#ifdef PBL_SPEAKER
    dict_write_int32(out, MESSAGE_KEY_Speaker, 1);
#endif
    dict_write_int32(out, MESSAGE_KEY_Color, PBL_IF_COLOR_ELSE(1, 0));
    dict_write_int32(out, MESSAGE_KEY_Session, option);
    dict_write_int32(out, MESSAGE_KEY_SwapRating, swap_rating);
    dict_write_int32(out, MESSAGE_KEY_Reminder, minute);
    dict_write_int32(out, MESSAGE_KEY_Free, available());
    dict_write_int32(out, MESSAGE_KEY_Block, BLOCK);
    dict_write_int32(out, MESSAGE_KEY_Slots, SLOTS);
    dict_write_int32(out, MESSAGE_KEY_Now, installation);
  }
  app_message_outbox_send();
}

static void finish(const char *message) {
  reset_scroll();
  mode = MENU;
  if (!visible(deck))
    deck = adjacent(1);
  notice = message;
  layer_mark_dirty(root);
}

// Each transfer contains up to 16 (grade, front, back) records. Text is
// grouped in fours and split across as many storage keys as needed.
static void receive_block(DictionaryIterator *it, int i, int t, Tuple *raw) {
  if (!t || i < 0 || raw->type != TUPLE_BYTE_ARRAY) {
    ack(-2, t);
    return;
  }
  if (i == 0) {
    Tuple *n = dict_find(it, MESSAGE_KEY_Count),
          *title = dict_find(it, MESSAGE_KEY_Title);
    if (!n || n->length != 4 || n->value->int32 < 1 ||
        n->value->int32 > 20000 || !title || title->type != TUPLE_CSTRING ||
        title->length < 2 || title->length > 64) {
      ack(-2, t);
      return;
    }
    target = -1;
    for (int j = 0; j < SLOTS; j++) {
      Deck *d = &library[j];
      if (!d->count) {
        if (target < 0)
          target = j;
        continue;
      }
      if (d->token == t) {
        if (d->total < 0) {
          ack(-1, t);
          return;
        }
        if (d->total != n->value->int32) {
          ack(-2, t);
          return;
        }
        target = j;
        break;
      }
      if (!strcmp(d->name, title->value->cstring)) {
        ack(-2, t);
        return;
      }
    }
    if (target < 0) {
      ack(-3, t);
      return;
    }
    incoming = (Deck){t, target + 1, n->value->int32, "", 0};
    snprintf(incoming.name, sizeof(incoming.name), "%s", title->value->cstring);
    clear_blocks(incoming.bank);
    capacity = available() - (int)sizeof(Deck);
    Tuple *media = dict_find(it, MESSAGE_KEY_Media);
    media_size = media && media->length == 4 ? media->value->int32 : 0;
    media_received = 0;
    if (media_size < 0 || media_size > capacity) {
      target = -1;
      ack(-3, t);
      return;
    }
    received = used = 0;
  }
  if (i >= 20000) {
    if (target < 0 || t != incoming.token || received != incoming.count ||
        i - 20000 != media_received || raw->length == 0 || raw->length > 768 ||
        raw->length > media_size - media_received ||
        (raw->length < 768 && media_received + raw->length != media_size)) {
      ack(-2, t);
      return;
    }
    for (int pos = 0; pos < raw->length; pos += 256) {
      int len = raw->length - pos > 256 ? 256 : raw->length - pos;
      int key = IMAGE_KEY(incoming.bank, (media_received + pos) / 256);
      if (persist_write_data(key, raw->value->data + pos, len) != len)
        goto fail;
    }
    media_received += raw->length;
    goto check_media;
  }
  if (target < 0 || t != incoming.token || i != received ||
      i >= incoming.count) {
    ack(-2, t);
    return;
  }
  uint8_t *ptr = raw->value->data, *end = ptr + raw->length;
  static Packed states[BLOCK];
  static uint8_t text[4 * PAIR_SIZE];
  static int len;
  int bank = incoming.bank, n = 0;
  if (used + raw->length + media_size > capacity || ptr == end)
    goto fail;
  while (ptr < end) {
    int index = i + n;
    if (index >= incoming.count || end - ptr < 7)
      goto fail;
    if (index % 4 == 0)
      len = 0;
    memcpy(&states[index % BLOCK], ptr, 7);
    ptr += 7;
    uint8_t *start = ptr;
    for (int side = 0; side < 2; side++) {
      if (ptr == end || !*ptr)
        goto fail;
      while (ptr < end && *ptr)
        ptr++;
      if (ptr == end)
        goto fail;
      ptr++;
    }
    if (ptr - start > PAIR_SIZE)
      goto fail;
    memcpy(text + len, start, ptr - start);
    len += ptr - start;
    n++;
    if (index % 4 == 3 || index + 1 == incoming.count) {
      for (int pos = 0; pos < len; pos += 256) {
        int bytes = len - pos > 256 ? 256 : len - pos;
        if (persist_write_data(segment(bank, index, pos / 256), text + pos,
                               bytes) != bytes)
          goto fail;
      }
    }
    if (index % BLOCK == BLOCK - 1 || index + 1 == incoming.count) {
      int bytes = (index % BLOCK + 1) * sizeof(Packed);
      if (persist_write_data(GRADE_KEY(bank, index), states, bytes) != bytes)
        goto fail;
    }
  }
  used += raw->length;
  received += n;
  if (received < incoming.count) {
    snprintf(progress, sizeof(progress), "Saving %d%%",
             100 * received / incoming.count);
    notice = progress;
    layer_mark_dirty(root);
    ack(received, t);
    return;
  }
check_media:
  if (media_received < media_size) {
    snprintf(progress, sizeof(progress), "Images %d%%",
             100 * media_received / media_size);
    notice = progress;
    layer_mark_dirty(root);
    ack(20000 + media_received, t);
    return;
  }
  used += media_size;
  Deck old = library[target];
  // Grades on the watch may be newer than the phone's last snapshot.
  if (old.count) {
    for (int j = 0; j < old.count; j++) {
      Entry e;
      if (persist_read_data(BANK(old.bank) + j, &e, sizeof(e)) != sizeof(e))
        goto fail;
      int id = e.id[0] + 256 * e.id[1];
      int key = GRADE_KEY(incoming.bank, id),
          bytes = persist_read_data(key, states, sizeof(states));
      if (id >= incoming.count || bytes < 7 * (id % BLOCK + 1))
        goto fail;
      states[id % BLOCK] = e.state;
      if (persist_write_data(key, states, bytes) != bytes)
        goto fail;
    }
  }
  incoming.total = -used;
  if (persist_write_data(metadata(target), &incoming, sizeof(incoming)) !=
      sizeof(incoming))
    goto fail;
  library[target] = incoming;
  if (old.count)
    erase_bank(old.bank);
  deck = target;
  target = -1;
  finish("Imported");
  ack(-1, t);
  return;
fail:
  clear_blocks(incoming.bank);
  target = -1;
  ack(-3, t);
}
static void inbox(DictionaryIterator *it, void *unused) {
  Tuple *idx = dict_find(it, MESSAGE_KEY_Index),
        *token = dict_find(it, MESSAGE_KEY_Token);
  if (!idx || !token || idx->length != 4 || token->length != 4)
    return;
  int i = idx->value->int32, t = token->value->int32;
  if (i == -6 || i == -7) {
    backup_message(it, i, t);
    return;
  }
  Tuple *raw = dict_find(it, MESSAGE_KEY_Block);
  if (raw) {
    receive_block(it, i, t, raw);
    return;
  }
  if (i == -1) {
    inventory(t);
    return;
  }
  if (i == -4) {
    Tuple *size = dict_find(it, MESSAGE_KEY_Session),
          *at = dict_find(it, MESSAGE_KEY_Reminder);
    Tuple *swap = dict_find(it, MESSAGE_KEY_SwapRating);
    if ((swap && (swap->length != 4 || swap->value->uint32 > 1)) || !size ||
        !at || size->length != 4 || at->length != 4 || size->value->int32 < 0 ||
        size->value->int32 >= OPTIONS || at->value->int32 < -1 ||
        at->value->int32 >= 1440) {
      ack(-2, t);
      return;
    }
    int next = size->value->int32, when = at->value->int32;
    bool next_swap = swap ? swap->value->int32 : swap_rating;
    if (when != minute &&
        (!schedule(when) || persist_write_int(REMINDER_KEY, when) != 4)) {
      schedule(minute);
      ack(-2, t);
      return;
    }
    if ((next != option || next_swap != swap_rating) &&
        persist_write_int(SESSION_KEY,
                          next | (next_swap ? SWAP_RATING_BIT : 0)) != 4) {
      if (when != minute) {
        persist_write_int(REMINDER_KEY, minute);
        schedule(minute);
      }
      ack(-2, t);
      return;
    }
    swap_rating = next_swap;
    option = next;
    minute = when;
    finish("Saved");
    ack(-1, t);
    return;
  }
  int empty = -1;
  for (int j = 0; j < SLOTS; j++) {
    if (!library[j].count) {
      if (empty < 0)
        empty = j;
      continue;
    }
    if (library[j].token != t)
      continue;
    if (i == -3) {
      if (persist_delete(metadata(j)) < 0) {
        ack(-2, t);
        return;
      }
      persist_delete(VERSION_KEY(j));
      clear_mask(library[j].bank);
      if (library[j].total < 0)
        clear_blocks(library[j].bank);
      else
        erase_bank(library[j].bank);
      library[j] = (Deck){0};
      finish("Removed");
    }
    ack(-1, t);
    return; // duplicate commit or removal
  }
  if (i == -5) {
    if (t < FLAGS_TOKEN) {
      ack(-2, t);
      return;
    }
    int source = 2147483647 - t;
    if (empty < 0 || !seed_deck(source, empty, source == 4 ? 8 : 100)) {
      ack(-3, t);
      return;
    }
    deck = empty;
    finish("Added");
    ack(-1, t);
    return;
  }
  if (i == -3) {
    ack(-1, t);
    return;
  }
  if (i == 0) {
    Tuple *n = dict_find(it, MESSAGE_KEY_Count),
          *name = dict_find(it, MESSAGE_KEY_Title);
    if (!t || !n || n->length != 4 || !name || name->type != TUPLE_CSTRING ||
        name->length < 2 || name->length > sizeof(incoming.name) ||
        n->value->int32 < 1 || n->value->int32 > PAGE) {
      ack(-2, t);
      return;
    }
    if (empty < 0) {
      ack(-3, t);
      return;
    }
    for (int j = 0; j < SLOTS; j++)
      if (library[j].count && !strcmp(library[j].name, name->value->cstring)) {
        ack(-2, t);
        return;
      }
    target = empty;
    incoming = (Deck){t, target + 1, n->value->int32, "", 0};
    snprintf(incoming.name, sizeof(incoming.name), "%s", name->value->cstring);
    received = used = 0;
    erase_bank(incoming.bank);
    capacity = available();
  }
  Tuple *f = dict_find(it, MESSAGE_KEY_Front),
        *b = dict_find(it, MESSAGE_KEY_Back);
  if (target < 0 || !f || !b || f->type != TUPLE_CSTRING ||
      b->type != TUPLE_CSTRING || f->length < 2 || b->length < 2 ||
      t != incoming.token || i != received || i >= incoming.count ||
      f->length + b->length > 54 ||
      (!incoming.total && used + f->length + b->length > BANK_SIZE)) {
    ack(-2, t);
    return;
  }
  int size = f->length + b->length;
  uint8_t data[RECORD_SIZE] = {0};
  memcpy(data, f->value->cstring, f->length);
  memcpy(data + f->length, b->value->cstring, b->length);
  int required = sizeof(Deck) + used + size + incoming.count * sizeof(Packed);
  if (required > capacity ||
      persist_write_data(BANK(incoming.bank) + i, data, size) != size) {
    erase_bank(incoming.bank);
    target = -1;
    ack(-3, t);
    return;
  }
  used += size;
  if (++received < incoming.count) {
    ack(received, t);
    return;
  }
  // Only a complete deck gets a directory entry. Never overwrite a live slot.
  if (persist_write_data(metadata(target), &incoming, sizeof(incoming)) !=
      sizeof(incoming)) {
    erase_bank(incoming.bank);
    target = -1;
    ack(-2, t);
    return;
  }
  library[target] = incoming;
  deck = target;
  target = -1;
  finish("Imported");
  ack(-1, t);
}

// Copy example content once into ordinary, removable decks. A 1.4
// installation already has per-card grades in 25-card pages.
static bool seed_deck(int source, int slot, int n) {
  Deck d = {2147483647 - source, slot + 1, n, "", 0};
  snprintf(d.name, sizeof(d.name), "%s", names[source]);
  ResHandle r = resource_get_handle(RESOURCE_ID_CARDS);
  int room = available() - (int)sizeof(Deck);
  for (int i = 0; i < n; i += 4) {
    int first = (source == 5 ? 416 : source * 100) + i, end = first + (n - i < 4 ? n - i : 4);
    uint16_t from = 0, to = resource_size(r);
    resource_load_byte_range(r, first * 2, (uint8_t *)&from, 2);
    resource_load_byte_range(r, end * 2, (uint8_t *)&to, 2);
    uint8_t text[256];
    int len = to - from;
    if (len <= 0 || len > room || len > 4096)
      goto fail;
    for (int offset = 0; offset < len; offset += 256) {
      int size = len - offset > 256 ? 256 : len - offset;
      if (resource_load_byte_range(r, from + offset, text, size) !=
              (size_t)size ||
          persist_write_data(segment(d.bank, i, offset / 256), text, size) !=
              size)
        goto fail;
    }
    d.total -= len;
    room -= len;
  }
  for (int i = 0; i < n; i += BLOCK) {
    Packed states[BLOCK] = {0}, previous[PAGE] = {0};
    int amount = block_size(i, n);
    for (int j = 0; j < amount; j++) {
      if (source < 4 && (!j || (i + j) % PAGE == 0)) {
        memset(previous, 0, sizeof(previous));
        persist_read_data(10 + 4 * source + (i + j) / PAGE, previous,
                          sizeof(previous));
      }
      states[j] = previous[(i + j) % PAGE];
    }
    int len = amount * sizeof(Packed);
    if (len > room ||
        persist_write_data(GRADE_KEY(d.bank, i), states, len) != len)
      goto fail;
    d.total -= len;
    room -= len;
  }
  if (persist_write_data(metadata(slot), &d, sizeof(d)) != sizeof(d))
    goto fail;
  library[slot] = d;
  if (source < 4 && n == 100)
    for (int j = 0; j < 4; j++)
      persist_delete(10 + 4 * source + j);
  return true;
fail:
  clear_blocks(d.bank);
  return false;
}
static void preload_original(void) {
  int seeded = persist_read_int(SEEDED_KEY);
  for (int i = 0; i < SLOTS; i++) {
    if (library[i].count && library[i].token == GUIDE_TOKEN) {
      deck = i;
      return;
    }
  }
  if (seeded >= 2)
    return;
  for (int i = 0; i < SLOTS; i++) {
    if (!library[i].count) {
      if (seed_deck(4, i, 8))
        deck = i;
      break;
    }
  }
  if (seeded) {
    persist_write_int(SEEDED_KEY, 2);
    return;
  }
  int hidden = persist_read_int(HIDDEN_KEY) & 15;
  bool small = persist_get_max_size() < 16384;
  for (int source = 0; source < 4; source++) {
    if (hidden & (1 << source))
      continue;
    int slot = -1;
    bool exists = false;
    for (int j = 0; j < SLOTS; j++) {
      if (!library[j].count && slot < 0)
        slot = j;
      if (!strcmp(library[j].name, names[source]))
        exists = true;
    }
    if (exists || slot < 0)
      continue;
    if (small) {
      if (seed_deck(source, slot, 20))
        break;
    } else
      seed_deck(source, slot, 100);
  }
  persist_write_int(SEEDED_KEY, 2);
}

static void preload(void) {
  preload_original();
  if (persist_read_int(SEEDED_KEY) >= 3)
    return;
  int slot = -1;
  for (int j = 0; j < SLOTS; j++) {
    if (library[j].count && (library[j].token == FLAGS_TOKEN ||
                             !strcmp(library[j].name, names[5]))) {
      slot = -1;
      break;
    }
    if (!library[j].count && slot < 0)
      slot = j;
  }
  if (slot >= 0)
    seed_deck(5, slot, 100);
  // If full, the user can add Flags later from settings.
  persist_write_int(SEEDED_KEY, 3);
}

int main(void) {

  for (int i = 0; i < SLOTS; i++) {
    Deck *d = &library[i];
    int len = persist_read_data(metadata(i), d, sizeof(*d));
    if ((len != 36 && len != sizeof(*d)) || d->count < 1 ||
        d->count > (d->total < 0 ? 20000 : PAGE) ||
        (d->bank != i + 1 && !(i == 0 && d->bank == 0)))
      *d = (Deck){0};
  }
  // Recover text left before an interrupted commit, including the old spare
  // bank.
  for (int b = 0; b <= SLOTS; b++) {
    Deck *d = &library[b ? b - 1 : 0];
    if (b && d->total >= 0 && persist_exists(TEXT_KEY(b, 0)))
      clear_blocks(b);
    if ((!d->count || d->bank != b || d->total < 0) && persist_exists(BANK(b)))
      erase_bank(b);
  }
  installation = persist_read_int(INSTALL_KEY);
  if (!installation) {
    installation = (int)time(NULL);
    persist_write_int(INSTALL_KEY, installation);
  }
  preload();
  if (!visible(deck))
    deck = adjacent(1);
  if (persist_exists(REMINDER_KEY))
    minute = persist_read_int(REMINDER_KEY);
  if (persist_exists(SESSION_KEY)) {
    int saved = persist_read_int(SESSION_KEY);
    if (saved >= 0 && saved < 64) {
      // Older releases packed extra preferences above the session index.
      option = saved & 3;
      swap_rating = (saved & SWAP_RATING_BIT) != 0;
    }
  }
  window = window_create();
  window_set_background_color(window, GColorBlack);
  root = window_get_root_layer(window);
  layer_set_update_proc(root, draw);
  scroll_layer = layer_create(layer_get_bounds(root));
  layer_set_update_proc(scroll_layer, draw_scroll);
  layer_set_clips(scroll_layer, true);
  layer_set_hidden(scroll_layer, true);
  layer_add_child(root, scroll_layer);
  window_set_click_config_provider(window, clicks);
  window_stack_push(window, true);
  wakeup_service_subscribe(wake);
  if (launch_reason() == APP_LAUNCH_WAKEUP)
    wake(0, 0);
  else if (minute >= 0 && !schedule(minute))
    notice = "Alarm failed";
  app_message_register_inbox_received(inbox);
  app_message_open(1152, 320);
  app_event_loop();
  if (study_font)
    ffont_destroy(study_font);
  reset_scroll();
  if (unicode_font)
    fonts_unload_custom_font(unicode_font);
  layer_destroy(scroll_layer);
  window_destroy(window);
}
