# build: b2
printf "ch09 b2 sizeof(raw_spinlock_t)=%lu spinlock_t=%lu struct mutex=%lu\n", sizeof(raw_spinlock_t), sizeof(spinlock_t), sizeof(struct mutex)
printf "ch09 b2 offsetof mutex.owner=%lu wait_lock=%lu osq=%lu first_waiter=%lu\n", (unsigned long)&((struct mutex *)0)->owner, (unsigned long)&((struct mutex *)0)->wait_lock, (unsigned long)&((struct mutex *)0)->osq, (unsigned long)&((struct mutex *)0)->first_waiter
printf "ch09 b2 sizeof(struct held_lock)=%lu MAX_LOCK_DEPTH=%lu\n", sizeof(struct held_lock), sizeof(((struct task_struct *)0)->held_locks)/sizeof(struct held_lock)
