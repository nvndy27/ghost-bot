//! Model files out of a .tar.bz2. Only the file name counts, never the path in the archive, so nothing lands outside the folder.
use std::fs::File;
use std::io::{self, BufReader};
use std::path::Path;

fn wanted(name: &str) -> bool {
    name == "LICENSE" || [".onnx", ".bin", ".txt", ".json"].iter().any(|end| name.ends_with(end))
}

pub fn unpack(archive: &Path, folder: &Path) -> io::Result<()> {
    std::fs::create_dir_all(folder)?;
    let mut archive = tar::Archive::new(bzip2::read::MultiBzDecoder::new(BufReader::with_capacity(1 << 20, File::open(archive)?)));
    for entry in archive.entries()? {
        let mut entry = entry?;
        let path = entry.path()?.into_owned();
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else { continue };
        if !entry.header().entry_type().is_file() || !wanted(name) || path.iter().any(|part| part == "test_wavs") {
            continue;
        }
        io::copy(&mut entry, &mut File::create(folder.join(name))?)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_only_the_model_files_and_stays_in_the_folder() {
        let home = std::env::temp_dir().join(format!("ghost-unpack-{}", std::process::id()));
        std::fs::create_dir_all(&home).unwrap();
        let file = home.join("a.tar.bz2");
        let mut tar = tar::Builder::new(bzip2::write::BzEncoder::new(File::create(&file).unwrap(), bzip2::Compression::fast()));
        for name in ["pack/model.onnx", "pack/test_wavs/words.txt", "pack/run.exe", "pack/deep/tokens.txt"] {
            let mut header = tar::Header::new_gnu();
            header.set_size(2);
            header.set_cksum();
            tar.append_data(&mut header, name, &b"ok"[..]).unwrap();
        }
        tar.into_inner().unwrap().finish().unwrap();
        let to = home.join("out");
        unpack(&file, &to).unwrap();
        let mut names: Vec<_> = std::fs::read_dir(&to).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        names.sort();
        assert_eq!(names, ["model.onnx", "tokens.txt"]);
        assert!(unpack(&to.join("model.onnx"), &to).is_err());
        std::fs::remove_dir_all(&home).unwrap();
    }
}
