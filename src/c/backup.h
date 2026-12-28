#pragma once
// Phone requests one bounded page at a time. Never accept a persistence key
// from the phone. Cursors 0..1249 are grades, 10000..89999 text, then media.
#define INSTALL_KEY 6
#define VERSION_KEY(slot) (200 + (slot))
#define TEXT_CURSOR 10000
#define MEDIA_CURSOR 100000
static int installation;
static int version(int slot) { return persist_read_int(VERSION_KEY(slot)); }

static void changed(int page) {
  if (!paged())
    return;
  int rev = version(deck) + 1;
  persist_write_int(VERSION_KEY(deck), rev);
  DictionaryIterator *out;
  if (app_message_outbox_begin(&out) != APP_MSG_OK)
    return;
  dict_write_int32(out, MESSAGE_KEY_Index, -8);
  dict_write_int32(out, MESSAGE_KEY_Token, current()->token);
  dict_write_int32(out, MESSAGE_KEY_State, page);
  dict_write_int32(out, MESSAGE_KEY_Revision, rev);
  app_message_outbox_send();
}

static int read_progress(Deck *d, int page, uint8_t *data) {
  int start = page * BLOCK, len = block_size(start, d->count) * sizeof(Packed);
  if (persist_read_data(GRADE_KEY(d->bank, start), data + 2, len) != len)
    return 0;
  uint8_t mask[256] = {0};
  int key = MASK_KEY(d->bank, page / 128);
  if (persist_exists(key) && persist_read_data(key, mask, sizeof(mask)) < 0)
    return 0;
  memcpy(data, mask + 2 * (page % 128), 2);
  return len + 2;
}

// Recovery is additive. Never overwrite an existing review on this watch.
static bool merge_progress(Deck *d, int page, Tuple *raw) {
  uint8_t data[2 + BLOCK * sizeof(Packed)];
  int n = read_progress(d, page, data);
  if (!n || !raw || raw->type != TUPLE_BYTE_ARRAY || raw->length != n)
    return false;
  uint8_t *src = raw->value->data;
  const Packed empty = {0};
  for (int i = 2; i < n; i += sizeof(Packed)) {
    if (!memcmp(data + i, &empty, sizeof(empty)))
      memcpy(data + i, src + i, sizeof(empty));
  }
  if (persist_write_data(GRADE_KEY(d->bank, page * BLOCK), data + 2, n - 2) !=
      n - 2)
    return false;
  if (src[0] || src[1]) {
    int key = MASK_KEY(d->bank, page / 128);
    uint8_t mask[256] = {0};
    int len = (d->count + 7) / 8 - (page / 128) * 256;
    if (len > 256)
      len = 256;
    if (persist_exists(key) && persist_read_data(key, mask, sizeof(mask)) < 0)
      return false;
    mask[2 * (page % 128)] |= src[0];
    mask[2 * (page % 128) + 1] |= src[1];
    if (persist_write_data(key, mask, len) != len)
      return false;
  }
  return true;
}
static void backup_message(DictionaryIterator *it, int command, int token) {
  Tuple *state = dict_find(it, MESSAGE_KEY_State);
  if (!state || state->length != 4)
    return;
  int cursor = state->value->int32;
  int slot = 0;
  while (slot < SLOTS && library[slot].token != token)
    slot++;
  if (slot == SLOTS || library[slot].total >= 0 || cursor < 0 ||
      cursor > MEDIA_CURSOR + 65535) {
    if (command == -7)
      ack(-2, token);
    return;
  }
  Deck *d = &library[slot];
  uint8_t data[256];
  int n = 0, next = cursor + 1;
  if (command == -7) {
    if (cursor >= (d->count + BLOCK - 1) / BLOCK ||
        !merge_progress(d, cursor, dict_find(it, MESSAGE_KEY_Hidden))) {
      ack(-2, token);
      return;
    }
    persist_write_int(VERSION_KEY(slot), version(slot) + 1);
    finish("Restored");
    ack(cursor + 1, token);
    return;
  }
  if (cursor < TEXT_CURSOR) {
    if (cursor * BLOCK >= d->count)
      return;
    n = read_progress(d, cursor, data);
    if (!n)
      return;
    if (next * BLOCK >= d->count)
      next = -1;
  } else if (cursor < MEDIA_CURSOR) {
    int group = (cursor - TEXT_CURSOR) / 16, part = (cursor - TEXT_CURSOR) % 16;
    if (group * 4 >= d->count)
      return;
    n = persist_read_data(segment(d->bank, group * 4, part), data,
                          sizeof(data));
    if (n <= 0)
      return;
    if (part == 15 || !persist_exists(segment(d->bank, group * 4, part + 1)))
      next = (group + 1) * 4 >= d->count ? MEDIA_CURSOR
                                         : TEXT_CURSOR + (group + 1) * 16;
  } else {
    int key = IMAGE_KEY(d->bank, cursor - MEDIA_CURSOR);
    if (persist_exists(key)) {
      n = persist_read_data(key, data, sizeof(data));
      if (n <= 0)
        return;
    }
    if (!n || !persist_exists(key + 1))
      next = -1;
  }
  DictionaryIterator *out;
  if (app_message_outbox_begin(&out) != APP_MSG_OK)
    return;
  dict_write_int32(out, MESSAGE_KEY_Index, -6);
  dict_write_int32(out, MESSAGE_KEY_Token, token);
  dict_write_int32(out, MESSAGE_KEY_State, cursor);
  dict_write_int32(out, MESSAGE_KEY_Ack, next);
  dict_write_int32(out, MESSAGE_KEY_Revision, version(slot));
  if (n)
    dict_write_data(out, MESSAGE_KEY_Block, data, n);
  app_message_outbox_send();
}
