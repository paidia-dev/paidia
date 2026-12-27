/* SPDX-License-Identifier: MIT OR Apache-2.0 */
/*
 * Brotli's own decoder as a WebAssembly module without a C library, for `unpacker.ts` (docs/plan.md D19).
 * modules/dev/brotli.nix compiles it with the sources of brotli (MIT, ./LICENSE).
 *
 * All its memory is there from the start, enough for every file by RFC 7932, whose window is at most 16 MiB:
 * a file never makes it grow. One with a larger window is not of that standard, and is refused.
 *
 *   input()    begins a new file: where its stored bytes are put, at most `CHUNK` at a time; 0 if it cannot
 *   output()   where the unpacked bytes are
 *   feed(n)    n stored bytes lie there
 *   step()     unpacks into the output: how many bytes, or -1 for what is no brotli stream. As many as `CHUNK`:
 *              there may be more to take before the next bytes are put
 */
#include <brotli/decode.h>
#include <stdlib.h>

#define EXPORT(name) __attribute__((export_name(#name)))
#define CHUNK (1 << 18)
/*
 * The window, and twice the most that one part of a file (a meta-block) needs: 256 tables for each of the three
 * alphabets are 2.7 MB. Twice, for the first ones lie below the window, and their place is not used again.
 */
#define POOL ((1 << 24) + 2 * (3 << 20))

/* A block of the pool: what it holds comes after it. */
typedef struct {
  size_t before;
  size_t used;
} Block;

static unsigned char in[CHUNK], out[CHUNK];
static unsigned char pool[POOL] __attribute__((aligned(8)));
/* Where the last block begins, and where the next one will. */
static size_t last, top;
static BrotliDecoderState* state;
static const uint8_t* next;
static size_t left;

static void* take(void* none, size_t size) {
  Block* block = (Block*)(pool + top);
  (void)none;
  if (size > POOL - 16 || top + sizeof(Block) + size > POOL - 16) return 0;
  block->before = last;
  block->used = 1;
  last = top;
  top += sizeof(Block) + ((size + 7) & ~(size_t)7);
  return block + 1;
}

/* A block's place is free again once those after it are free too. */
static void give(void* none, void* held) {
  (void)none;
  if (!held) return;
  ((Block*)held - 1)->used = 0;
  while (top > 0 && !((Block*)(pool + last))->used) {
    top = last;
    last = ((Block*)(pool + top))->before;
  }
}

/* Brotli names these two for whoever gives it no functions of their own. */
void* malloc(size_t size) {
  (void)size;
  return 0;
}
void free(void* held) { (void)held; }

EXPORT(input) unsigned char* input(void) {
  last = top = 0;
  state = BrotliDecoderCreateInstance(take, give, 0);
  /* The whole window at once: one that grows would lie there twice. */
  if (!state || !BrotliDecoderSetParameter(
                    state, BROTLI_DECODER_PARAM_DISABLE_RING_BUFFER_REALLOCATION, 1))
    return 0;
  return in;
}

EXPORT(output) unsigned char* output(void) { return out; }

EXPORT(feed) void feed(size_t size) {
  next = in;
  left = size;
}

EXPORT(step) int step(void) {
  size_t room = CHUNK;
  uint8_t* to = out;
  if (BrotliDecoderDecompressStream(state, &left, &next, &room, &to, 0) ==
      BROTLI_DECODER_RESULT_ERROR)
    return -1;
  return CHUNK - (int)room;
}
