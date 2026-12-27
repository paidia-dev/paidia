/* SPDX-License-Identifier: MIT OR Apache-2.0 */
/* What brotli's sources ask of a C library's stdlib.h: `decoder.c` has both, and gives no memory by them. */
#pragma once
#include <stddef.h>
void* malloc(size_t);
void free(void*);
