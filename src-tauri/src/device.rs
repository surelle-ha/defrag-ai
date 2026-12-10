use serde::Serialize;
use std::path::Path;
use sysinfo::{Disks, System};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub cpu: String,
    pub cores: usize,
    pub total_ram: u64,
    pub available_ram: u64,
    pub free_disk: u64,
    pub total_disk: u64,
    pub storage_volume: String,
    pub os: String,
    pub os_version: String,
    pub architecture: &'static str,
    pub host_name: String,
    pub supported: bool,
    pub class: &'static str,
}

pub fn detect(path: &Path) -> Device {
    let mut system = System::new();
    system.refresh_memory();
    system.refresh_cpu_all();
    let total = system.total_memory();
    let disks = Disks::new_with_refreshed_list();
    let disk = disks
        .list()
        .iter()
        .filter(|disk| path.starts_with(disk.mount_point()))
        .max_by_key(|disk| disk.mount_point().as_os_str().len());
    #[cfg(target_arch = "x86_64")]
    let supported = cfg!(windows) && std::is_x86_feature_detected!("avx2");
    #[cfg(not(target_arch = "x86_64"))]
    let supported = false;
    Device {
        cpu: system
            .cpus()
            .first()
            .map(|cpu| cpu.brand().to_string())
            .unwrap_or_default(),
        cores: system.cpus().len(),
        total_ram: total,
        available_ram: system.available_memory(),
        free_disk: disk.map(|disk| disk.available_space()).unwrap_or(0),
        total_disk: disk.map(|disk| disk.total_space()).unwrap_or(0),
        storage_volume: disk
            .map(|disk| disk.mount_point().display().to_string())
            .unwrap_or_default(),
        os: System::name().unwrap_or_else(|| "Unknown".into()),
        os_version: System::os_version().unwrap_or_default(),
        architecture: std::env::consts::ARCH,
        host_name: System::host_name().unwrap_or_else(|| "This device".into()),
        supported,
        class: if !supported {
            "Unsupported"
        } else if total >= 24 * 1024 * 1024 * 1024 {
            "High capacity"
        } else if total >= 12 * 1024 * 1024 * 1024 {
            "Balanced"
        } else {
            "Lightweight"
        },
    }
}

pub fn fits_memory(total: u64, min_gb: f64) -> bool {
    // Allow for hardware-reserved RAM on devices sold as e.g. 16 GB.
    total as f64 >= min_gb * 1_000_000_000.0
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn memory_thresholds_include_hardware_reservations() {
        assert!(fits_memory(15_500_000_000, 10.0));
        assert!(!fits_memory(7_500_000_000, 10.0));
        assert!(fits_memory(3_900_000_000, 3.0));
    }
}
