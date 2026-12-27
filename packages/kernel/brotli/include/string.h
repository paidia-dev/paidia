/* SPDX-License-Identifier: MIT OR Apache-2.0 */
/* What brotli's sources ask of a C library's string.h, where there is none: WebAssembly's own instructions copy and fill. */
#pragma once
#include <stddef.h>
void* memcpy(void*, const void*, size_t);
void* memmove(void*, const void*, size_t);
void* memset(void*, int, size_t);
