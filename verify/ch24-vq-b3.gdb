# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch24-virtio.cpio -global virtio-mmio.force-legacy=false -drive file=/var/tmp/linux-tutor-ch24.img,if=none,id=d0,format=raw,snapshot=on -device virtio-blk-device,drive=d0
# 先跑 apps/ch24-lab/build.sh。一次 4 KiB 的 O_DIRECT 讀：填 desc、更新 avail、要不要 kick、中斷、讀 used。
# 這裡沒有 KVM：virtio 的裝置端是 QEMU，driver 端是這顆 kernel。
set print address off
set print thread-events off
python
def v(e):
    return gdb.parse_and_eval(e)
def go():
    gdb.execute("continue")
    return gdb.selected_frame().name()
def once(spec):
    gdb.execute("delete")
    gdb.execute("hbreak " + spec)
    go()
# vblk 的第一個 pread 之後，第一個進 virtio-blk 的 request
gdb.execute("hbreak __arm64_sys_pread64")
go()
gdb.execute("delete")
gdb.execute("hbreak virtio_queue_rq")
go()
gdb.execute("delete")
gdb.execute("hbreak virtqueue_add_split")
go()
gdb.execute("delete")
vq = v("(struct vring_virtqueue *)$x0")
ring = vq["split"]["vring"]
head = int(vq["free_head"])
num, total_sg = int(ring["num"]), int(v("(unsigned)$x2"))
free0, avail0 = int(vq["vq"]["num_free"]), int(ring["avail"]["idx"])
print("ch24 vq add: ring num=%d total_sg=%d out_sgs=%d in_sgs=%d" % (num, total_sg, int(v("(unsigned)$x3")), int(v("(unsigned)$x4"))))
once("virtqueue_kick_prepare_split")
d = ring["desc"][head]
print("ch24 vq head desc: flags=%d len=%d (indirect=%d)" % (int(d["flags"]), int(d["len"]), (int(d["flags"]) >> 2) & 1))
ind = vq["split"]["desc_state"][head]["indir_desc"].cast(v("(struct vring_desc *)0").type)
for i in range(total_sg):
    e = ind[i]
    print("ch24 vq   indirect[%d]: len=%d flags=%d next=%s" % (i, int(e["len"]), int(e["flags"]), int(e["next"]) if int(e["flags"]) & 1 else "-"))
print("ch24 vq avail: idx +%d ring[old]==head %d num_free -%d" % (int(ring["avail"]["idx"]) - avail0 & 0xffff,
      int(ring["avail"]["ring"][avail0 % num]) == head, free0 - int(vq["vq"]["num_free"])))
avail_event = int(v("*(unsigned short *)&((struct vring_virtqueue *)%d)->split.vring.used->ring[%d]" % (int(vq), num)))
new = int(vq["split"]["avail_idx_shadow"])
print("ch24 vq kick_prepare: event=%d avail_event==old %d" % (int(vq["event"]), avail_event == (new - 1) & 0xffff))
used0 = int(vq["last_used_idx"])
once("vring_interrupt if $x1 == %d" % int(vq))
u = ring["used"]
e = u["ring"][used0 % num]
print("ch24 vq vring_interrupt: used->idx - last_used_idx = %d, used.id==head %d, used.len=%d" %
      ((int(u["idx"]) - used0) & 0xffff, int(e["id"]) == head, int(e["len"])))
once("virtqueue_get_buf_ctx_split")
gdb.execute("finish", to_string=True)
used_event = int(ring["avail"]["ring"][num])
print("ch24 vq get_buf: num_free back %d, free_head==head %d, used_event==last_used_idx %d, avail.flags=%d, shadow.NO_INTERRUPT=%d" %
      (int(vq["vq"]["num_free"]) == free0, int(vq["free_head"]) == head, used_event == int(vq["last_used_idx"]), int(ring["avail"]["flags"]), int(vq["split"]["avail_flags_shadow"]) & 1))
end
