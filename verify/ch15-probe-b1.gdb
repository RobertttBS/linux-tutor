# build: b1
# 開機時：哪些 device tree 節點變成 platform device，哪些 (device, driver) 進了 really_probe
set print address off
printf "ch15 sizeof kobject=%lu device=%lu device_private=%lu platform_device=%lu\n", sizeof(struct kobject), sizeof(struct device), sizeof(struct device_private), sizeof(struct platform_device)
break of_platform_device_create_pdata
commands
silent
printf "ch15 of-create node=%s\n", np->full_name
continue
end
break really_probe
commands
silent
printf "ch15 probe dev=%s bus=%s drv=%s\n", dev->kobj.name, drv->bus->name, drv->name
printf "ch15   bus->probe=%d drv->probe=%d suppliers_empty=%d\n", drv->bus->probe != 0, drv->probe != 0, dev->links.suppliers.next == &dev->links.suppliers
continue
end
tbreak run_init_process
continue
printf "ch15 reached init\n"
