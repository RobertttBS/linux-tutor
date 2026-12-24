#!/bin/sh
/ptr
/sig
/vdso
grep -E 'vdso|vvar' /proc/self/maps
