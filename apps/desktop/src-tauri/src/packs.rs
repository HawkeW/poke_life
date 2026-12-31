use crate::store::{Result, Store};
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    io::Read,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager};

const MAX_ENTRIES: usize = 512;
const MAX_FILE_BYTES: u64 = 32 * 1024 * 1024;
const MAX_TOTAL_BYTES: u64 = 64 * 1024 * 1024;
const MAX_MANIFEST_BYTES: u64 = 256 * 1024;
const MAX_RATIO: u64 = 100;
const PACKS_KEY: &str = "packs.v1";
const RESERVED_ID: &str = "official.home";
const BUILTINS: [&str; 2] = ["human-v1", "office-v1"];
const ACTIONS: [&str; 11] = [
    "idle", "walk", "sit", "work", "rest", "sleep", "drink", "wave", "yay", "stretch", "cat",
];
const INTERACTIONS: [&str; 11] = [
    "drink", "cat", "exit", "souvenir", "flower", "person", "office", "walk", "surface", "sea",
    "travel",
];
const FURNITURE_KINDS: [&str; 9] = [
    "desk",
    "sofa",
    "bed",
    "lamp",
    "plant",
    "cat",
    "cup",
    "souvenir",
    "decoration",
];

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPack {
    pub id: String,
    pub name: String,
    pub version: String,
    pub enabled: bool,
    pub installed_at: String,
    pub files: usize,
}

// ---------------------------------------------------------------------------
// Manifest schema. Mirrors packages/contracts/src/pack.ts; serde rejects any
// unknown field so a pack cannot smuggle extra payloads past validation.
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Manifest {
    schema_version: u32,
    id: String,
    version: String,
    name: String,
    license: String,
    people: Vec<Person>,
    styles: Vec<Style>,
    interactions: Vec<Interaction>,
    slots: Slots,
    sprites: Vec<Sprite>,
    rooms: Vec<Room>,
    files: Vec<DeclaredFile>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Person {
    id: String,
    name: String,
    body: String,
    identity: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Style {
    id: String,
    name: String,
    scale: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Interaction {
    id: String,
    kind: String,
    label: String,
    slot: Option<String>,
    anchor: Option<[f64; 2]>,
    node: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Slots {
    scene: Vec<SceneSlot>,
    furniture: Vec<FurnitureDecl>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct SceneSlot {
    id: String,
    kind: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct FurnitureDecl {
    id: String,
    kind: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Sprite {
    person: String,
    style: String,
    body: String,
    renderers: SpriteRenderers,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct SpriteRenderers {
    #[serde(rename = "2d")]
    two: Option<Sprite2d>,
    #[serde(rename = "3d")]
    three: Option<Sprite3d>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Sprite2d {
    file: String,
    frame: [u32; 2],
    columns: u32,
    rows: u32,
    transparent: bool,
    directions: Vec<String>,
    mirror_left: bool,
    anchor: [f64; 2],
    seat: [f64; 2],
    clips: Clips2d,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Clips2d {
    idle: Clip2d,
    walk: Option<Clip2d>,
    sit: Option<Clip2d>,
    work: Option<Clip2d>,
    rest: Option<Clip2d>,
    sleep: Option<Clip2d>,
    drink: Option<Clip2d>,
    wave: Option<Clip2d>,
    yay: Option<Clip2d>,
    stretch: Option<Clip2d>,
    cat: Option<Clip2d>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Clip2d {
    row: u32,
    frames: u32,
    fps: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Sprite3d {
    file: Option<String>,
    builtin: Option<String>,
    clips: Vec<Clip3d>,
    nodes: BTreeMap<String, [f64; 2]>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Clip3d {
    name: String,
    start: f64,
    end: f64,
    fps: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Room {
    id: String,
    name: String,
    anchors: Anchors,
    furniture: Vec<FurnitureSlot>,
    variants: Vec<RoomVariant>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Anchors {
    idle: [f64; 2],
    walk: [f64; 2],
    sit: [f64; 2],
    work: [f64; 2],
    rest: [f64; 2],
    sleep: [f64; 2],
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct FurnitureSlot {
    id: String,
    kind: String,
    anchor: [f64; 2],
    occludes: bool,
    renderers: FurnitureRenderers,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct FurnitureRenderers {
    #[serde(rename = "2d")]
    two: Option<Furniture2d>,
    #[serde(rename = "3d")]
    three: Option<Furniture3d>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Furniture2d {
    rect: [f64; 4],
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Furniture3d {
    file: Option<String>,
    builtin: Option<String>,
    position: [f64; 3],
    rotation: Option<[f64; 3]>,
    scale: Option<[f64; 3]>,
    node: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct RoomVariant {
    style: String,
    body: String,
    renderers: RoomRenderers,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct RoomRenderers {
    #[serde(rename = "2d")]
    two: Option<Room2d>,
    #[serde(rename = "3d")]
    three: Option<Room3d>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Room2d {
    file: String,
    size: [u32; 2],
    layers: Option<Vec<RoomLayer>>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct RoomLayer {
    id: String,
    file: String,
    size: [u32; 2],
    order: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Room3d {
    file: Option<String>,
    builtin: Option<String>,
    nodes: BTreeMap<String, [f64; 2]>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct DeclaredFile {
    path: String,
    sha256: String,
    bytes: u64,
    mime: String,
}

// ---------------------------------------------------------------------------
// Basic validators shared by paths, ids and binary formats.
// ---------------------------------------------------------------------------

fn safe_id(id: &str) -> bool {
    let bytes = id.as_bytes();
    (3..=96).contains(&bytes.len())
        && bytes[0].is_ascii_lowercase()
        && bytes
            .iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'.' || *c == b'-')
}

fn semver(version: &str) -> bool {
    let parts: Vec<&str> = version.split('.').collect();
    parts.len() == 3
        && parts
            .iter()
            .all(|part| !part.is_empty() && part.chars().all(|c| c.is_ascii_digit()))
}

fn node_name(name: &str) -> bool {
    let bytes = name.as_bytes();
    (1..=48).contains(&bytes.len())
        && bytes[0].is_ascii_lowercase()
        && bytes.iter().all(|c| {
            c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'_' || *c == b'.' || *c == b'-'
        })
}

fn clip_name(name: &str) -> bool {
    let bytes = name.as_bytes();
    (1..=48).contains(&bytes.len())
        && bytes[0].is_ascii_lowercase()
        && bytes
            .iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

fn action_of_clip(name: &str) -> Option<&'static str> {
    ACTIONS.iter().copied().find(|action| {
        name == *action
            || name
                .strip_prefix(action)
                .is_some_and(|rest| rest.starts_with('-'))
    })
}

// Package paths are relative and inert: no URLs, traversal, hidden files, scripts.
fn safe_relative_path(name: &str) -> Option<String> {
    if name.is_empty() || name.len() > 160 || name.contains('\\') || name.ends_with('/') {
        return None;
    }
    let segments: Vec<&str> = name.split('/').collect();
    let (last, parents) = segments.split_last()?;
    for segment in parents {
        if segment.is_empty()
            || segment.starts_with('.')
            || !segment
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        {
            return None;
        }
    }
    let stem = last
        .strip_suffix(".png")
        .or_else(|| last.strip_suffix(".glb"))?;
    if stem.is_empty()
        || !stem
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return None;
    }
    Some(name.to_string())
}

fn mime_for(path: &str) -> Option<&'static str> {
    if path.ends_with(".png") {
        Some("image/png")
    } else if path.ends_with(".glb") {
        Some("model/gltf-binary")
    } else {
        None
    }
}

fn in_unit(value: f64) -> bool {
    (0.0..=1.0).contains(&value)
}

fn vec2_unit(value: [f64; 2]) -> bool {
    value.iter().all(|v| in_unit(*v))
}

fn vec3_finite(value: [f64; 3], low: f64, high: f64) -> bool {
    value
        .iter()
        .all(|v| v.is_finite() && *v >= low && *v <= high)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn sha_format(value: &str) -> bool {
    value.len() == 64
        && value
            .chars()
            .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
}

fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = 0xffff_ffffu32;
    for byte in bytes {
        crc ^= u32::from(*byte);
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                (crc >> 1) ^ 0xedb8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

fn u16_at(bytes: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_le_bytes([*bytes.get(at)?, *bytes.get(at + 1)?]))
}
fn u32_at(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes([
        *bytes.get(at)?,
        *bytes.get(at + 1)?,
        *bytes.get(at + 2)?,
        *bytes.get(at + 3)?,
    ]))
}
fn be_u32(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes([
        *bytes.get(at)?,
        *bytes.get(at + 1)?,
        *bytes.get(at + 2)?,
        *bytes.get(at + 3)?,
    ]))
}

// ---------------------------------------------------------------------------
// Binary asset validation: real PNG decode checks and GLB structure checks.
// ---------------------------------------------------------------------------

fn validate_png(bytes: &[u8]) -> Result<(u32, u32)> {
    const SIGNATURE: &[u8; 8] = b"\x89PNG\r\n\x1a\n";
    if bytes.len() < 8 + 25 + 12 || &bytes[..8] != SIGNATURE {
        return Err("PNG 文件头无效".into());
    }
    let mut at = 8usize;
    let mut size = None;
    let mut idat = Vec::new();
    let mut ended = false;
    while at + 12 <= bytes.len() {
        let length = be_u32(bytes, at).ok_or("PNG 块损坏")? as usize;
        let kind = &bytes[at + 4..at + 8];
        let data_start = at + 8;
        let data_end = data_start.checked_add(length).ok_or("PNG 块越界")?;
        let crc_at = data_end;
        if crc_at + 4 > bytes.len() {
            return Err("PNG 块越界".into());
        }
        let expected = be_u32(bytes, crc_at).ok_or("PNG 块损坏")?;
        if crc32(&bytes[at + 4..data_end]) != expected {
            return Err("PNG 校验和不匹配".into());
        }
        let data = &bytes[data_start..data_end];
        if size.is_none() {
            if kind != b"IHDR" || length != 13 {
                return Err("PNG 缺少 IHDR".into());
            }
            let width = be_u32(data, 0).ok_or("PNG 尺寸无效")?;
            let height = be_u32(data, 4).ok_or("PNG 尺寸无效")?;
            if width == 0 || height == 0 || width > 4096 || height > 4096 {
                return Err("PNG 尺寸无效".into());
            }
            let depth = data[8];
            let color = data[9];
            let interlace = data[12];
            if depth != 8 || !(color == 2 || color == 6) || interlace > 1 {
                return Err("PNG 仅支持 8 位 RGB/RGBA".into());
            }
            size = Some((width, height));
        } else if kind == b"IDAT" {
            idat.extend_from_slice(data);
        } else if kind == b"IEND" {
            if length != 0 {
                return Err("PNG IEND 无效".into());
            }
            ended = true;
            at = crc_at + 4;
            break;
        } else if kind == b"IHDR" {
            return Err("PNG 包含重复 IHDR".into());
        }
        at = crc_at + 4;
    }
    let (width, height) = size.ok_or("PNG 缺少 IHDR")?;
    if !ended || at != bytes.len() {
        return Err("PNG 结构不完整".into());
    }
    if idat.is_empty() {
        return Err("PNG 缺少图像数据".into());
    }
    let mut decoded = Vec::new();
    flate2::read::ZlibDecoder::new(&idat[..])
        .take(MAX_FILE_BYTES * 2)
        .read_to_end(&mut decoded)
        .map_err(|_| "PNG 图像数据无法解码".to_string())?;
    if decoded.is_empty() {
        return Err("PNG 图像数据为空".into());
    }
    Ok((width, height))
}

#[derive(Debug, Default)]
struct GlbInfo {
    animations: HashSet<String>,
    nodes: HashSet<String>,
}

fn validate_glb(bytes: &[u8]) -> Result<GlbInfo> {
    if bytes.len() < 20 || &bytes[..4] != b"glTF" {
        return Err("GLB 文件头无效".into());
    }
    if u32_at(bytes, 4) != Some(2) {
        return Err("仅支持 glTF 2.0".into());
    }
    if u32_at(bytes, 8).map(u64::from) != Some(bytes.len() as u64) {
        return Err("GLB 长度不符".into());
    }
    let mut at = 12usize;
    let mut json: Option<&[u8]> = None;
    let mut bin_ok = false;
    while at + 8 <= bytes.len() {
        let length = u32_at(bytes, at).ok_or("GLB 块损坏")? as usize;
        let kind = u32_at(bytes, at + 4).ok_or("GLB 块损坏")?;
        let start = at + 8;
        let end = start.checked_add(length).ok_or("GLB 块越界")?;
        if end > bytes.len() || length % 4 != 0 {
            return Err("GLB 块损坏".into());
        }
        match kind {
            0x4e4f_534a if json.is_none() => json = Some(&bytes[start..end]),
            0x004e_4942 if !bin_ok && json.is_some() => bin_ok = true,
            _ => return Err("GLB 块类型无效".into()),
        }
        at = end;
    }
    if at != bytes.len() {
        return Err("GLB 结构不完整".into());
    }
    if !bin_ok {
        return Err("GLB 缺少 BIN 块".into());
    }
    let json = json.ok_or("GLB 缺少 JSON 块")?;
    let value: serde_json::Value =
        serde_json::from_slice(json).map_err(|_| "GLB JSON 无法解析".to_string())?;
    let version = value
        .pointer("/asset/version")
        .and_then(|v| v.as_str())
        .ok_or("GLB 缺少资产版本")?;
    if !version.starts_with("2.") {
        return Err("GLB 资产版本不受支持".into());
    }
    let mut info = GlbInfo::default();
    if let Some(animations) = value.get("animations").and_then(|v| v.as_array()) {
        for animation in animations {
            if let Some(name) = animation.get("name").and_then(|v| v.as_str()) {
                info.animations.insert(name.to_string());
            }
        }
    }
    if let Some(nodes) = value.get("nodes").and_then(|v| v.as_array()) {
        for node in nodes {
            if let Some(name) = node.get("name").and_then(|v| v.as_str()) {
                info.nodes.insert(name.to_string());
            }
        }
    }
    Ok(info)
}

// ---------------------------------------------------------------------------
// Manifest semantic validation.
// ---------------------------------------------------------------------------

#[derive(Default)]
struct Expectations {
    png: HashMap<String, Vec<(u32, u32, &'static str)>>,
    glb_clips: HashMap<String, Vec<String>>,
    glb_nodes: HashMap<String, Vec<String>>,
}

fn require_mime(file: &DeclaredFile, mime: &str, what: &str) -> Result<()> {
    if file.mime != mime {
        return Err(format!("{what}文件类型不符：{}", file.path));
    }
    Ok(())
}

fn validate_renderer_xor(
    file: &Option<String>,
    builtin: &Option<String>,
    what: &str,
) -> Result<()> {
    let has_file = file.is_some();
    let has_builtin = builtin.is_some();
    if has_file == has_builtin {
        return Err(format!("{what}必须且只能声明 GLB 文件或内置适配器之一"));
    }
    if let Some(name) = builtin {
        if !BUILTINS.contains(&name.as_str()) {
            return Err(format!("未知内置适配器：{name}"));
        }
    }
    Ok(())
}

fn expect_png(
    declared: &HashMap<&str, &DeclaredFile>,
    referenced: &mut HashSet<String>,
    expectations: &mut Expectations,
    path: &str,
    width: u32,
    height: u32,
    what: &'static str,
) -> Result<()> {
    let file = declared
        .get(path)
        .ok_or_else(|| format!("缺少{what}文件"))?;
    require_mime(file, "image/png", what)?;
    expectations
        .png
        .entry(path.to_string())
        .or_default()
        .push((width, height, what));
    referenced.insert(path.to_string());
    Ok(())
}

fn expect_glb(
    declared: &HashMap<&str, &DeclaredFile>,
    referenced: &mut HashSet<String>,
    expectations: &mut Expectations,
    path: &str,
    clips: &[String],
    nodes: &[String],
    what: &str,
) -> Result<()> {
    let file = declared
        .get(path)
        .ok_or_else(|| format!("缺少{what}文件"))?;
    require_mime(file, "model/gltf-binary", what)?;
    if !clips.is_empty() {
        expectations
            .glb_clips
            .entry(path.to_string())
            .or_default()
            .extend(clips.iter().cloned());
    }
    if !nodes.is_empty() {
        expectations
            .glb_nodes
            .entry(path.to_string())
            .or_default()
            .extend(nodes.iter().cloned());
    }
    referenced.insert(path.to_string());
    Ok(())
}

fn validate_manifest(manifest: &Manifest) -> Result<Expectations> {
    if manifest.schema_version != 2 {
        return Err("资源包版本不受支持".into());
    }
    if !safe_id(&manifest.id) {
        return Err("资源包标识不合法".into());
    }
    if manifest.id == RESERVED_ID {
        return Err("资源包标识为官方保留".into());
    }
    if !semver(&manifest.version) {
        return Err("资源包版本号不合法".into());
    }
    if manifest.name.is_empty()
        || manifest.name.chars().count() > 64
        || manifest.license.is_empty()
        || manifest.license.chars().count() > 128
    {
        return Err("资源包名称或许可证无效".into());
    }
    if !(1..=32).contains(&manifest.people.len())
        || !(1..=8).contains(&manifest.styles.len())
        || !(1..=32).contains(&manifest.interactions.len())
        || !(1..=256).contains(&manifest.sprites.len())
        || !(1..=32).contains(&manifest.rooms.len())
        || manifest.files.len() > 256
        || !(1..=16).contains(&manifest.slots.scene.len())
        || manifest.slots.furniture.len() > 64
    {
        return Err("资源包清单数量超出限制".into());
    }
    let mut style_ids = HashSet::new();
    for style in &manifest.styles {
        if !safe_id(&style.id) || style.name.is_empty() || style.name.chars().count() > 48 {
            return Err("画风定义无效".into());
        }
        if !style_ids.insert(style.id.as_str()) {
            return Err("画风 ID 重复".into());
        }
        if style.scale != "coarse" && style.scale != "fine" {
            return Err("画风缩放类型无效".into());
        }
    }
    let mut people = HashMap::new();
    for person in &manifest.people {
        if !safe_id(&person.id)
            || !safe_id(&person.body)
            || !safe_id(&person.identity)
            || person.name.is_empty()
            || person.name.chars().count() > 48
        {
            return Err("人物定义无效".into());
        }
        if people
            .insert(person.id.as_str(), person.body.as_str())
            .is_some()
        {
            return Err("人物 ID 重复".into());
        }
    }
    let bodies: HashSet<&str> = manifest.people.iter().map(|p| p.body.as_str()).collect();
    let mut interaction_ids = HashSet::new();
    for interaction in &manifest.interactions {
        if !safe_id(&interaction.id)
            || !INTERACTIONS.contains(&interaction.kind.as_str())
            || interaction.label.is_empty()
            || interaction.label.chars().count() > 48
        {
            return Err("交互定义无效".into());
        }
        if !interaction_ids.insert(interaction.id.as_str()) {
            return Err("交互 ID 重复".into());
        }
        if let Some(slot) = &interaction.slot {
            if !safe_id(slot) {
                return Err("交互槽位无效".into());
            }
        }
        if let Some(anchor) = interaction.anchor {
            if !vec2_unit(anchor) {
                return Err("交互锚点超出范围".into());
            }
        }
    }
    let mut scene_ids = HashSet::new();
    for slot in &manifest.slots.scene {
        if !safe_id(&slot.id) || !(slot.kind == "room" || slot.kind == "planet") {
            return Err("场景槽位无效".into());
        }
        if !scene_ids.insert(slot.id.as_str()) {
            return Err("场景槽位重复".into());
        }
    }
    let mut decl_kinds = HashMap::new();
    for slot in &manifest.slots.furniture {
        if !safe_id(&slot.id) || !FURNITURE_KINDS.contains(&slot.kind.as_str()) {
            return Err("家具槽位无效".into());
        }
        if decl_kinds
            .insert(slot.id.as_str(), slot.kind.as_str())
            .is_some()
        {
            return Err("家具槽位重复".into());
        }
    }
    let mut expectations = Expectations::default();
    let mut declared = HashMap::new();
    let mut total_bytes = 0u64;
    for file in &manifest.files {
        let normalized = safe_relative_path(&file.path).ok_or("资源包清单包含不允许的路径")?;
        if normalized != file.path {
            return Err("资源包清单路径不规范".into());
        }
        if declared.contains_key(file.path.as_str()) {
            return Err("资源包清单文件路径重复".into());
        }
        if !sha_format(&file.sha256) {
            return Err("资源包清单缺少合法哈希".into());
        }
        if file.bytes > MAX_FILE_BYTES {
            return Err("资源包文件过大".into());
        }
        if mime_for(&file.path) != Some(file.mime.as_str()) {
            return Err("资源包清单文件类型与扩展名不符".into());
        }
        total_bytes += file.bytes;
        declared.insert(file.path.as_str(), file);
    }
    if total_bytes > MAX_TOTAL_BYTES {
        return Err("资源包总体积过大".into());
    }
    let mut referenced: HashSet<String> = HashSet::new();

    let mut sprite_keys = HashSet::new();
    for sprite in &manifest.sprites {
        if !safe_id(&sprite.person) || !safe_id(&sprite.style) || !safe_id(&sprite.body) {
            return Err("人物精灵引用无效".into());
        }
        let Some(body) = people.get(sprite.person.as_str()) else {
            return Err("人物精灵引用缺失".into());
        };
        if *body != sprite.body {
            return Err("人物体型与声明不符".into());
        }
        if !style_ids.contains(sprite.style.as_str()) {
            return Err("人物精灵画风引用缺失".into());
        }
        if !sprite_keys.insert((sprite.person.as_str(), sprite.style.as_str())) {
            return Err("人物画风组合重复".into());
        }
        if sprite.renderers.two.is_none() && sprite.renderers.three.is_none() {
            return Err("人物缺少渲染器资源".into());
        }
        if let Some(two) = &sprite.renderers.two {
            let path = safe_relative_path(&two.file).ok_or("精灵文件路径不合法")?;
            if !two.transparent {
                return Err("精灵帧必须声明透明".into());
            }
            if two.directions.len() != 1 || two.directions[0] != "right" || !two.mirror_left {
                return Err("精灵方向声明无效".into());
            }
            if !(16..=512).contains(&two.frame[0])
                || !(16..=512).contains(&two.frame[1])
                || !(1..=32).contains(&two.columns)
                || !(1..=64).contains(&two.rows)
            {
                return Err("精灵帧尺寸无效".into());
            }
            if !vec2_unit(two.anchor) || !vec2_unit(two.seat) {
                return Err("精灵锚点超出范围".into());
            }
            let clips = [
                Some(&two.clips.idle),
                two.clips.walk.as_ref(),
                two.clips.sit.as_ref(),
                two.clips.work.as_ref(),
                two.clips.rest.as_ref(),
                two.clips.sleep.as_ref(),
                two.clips.drink.as_ref(),
                two.clips.wave.as_ref(),
                two.clips.yay.as_ref(),
                two.clips.stretch.as_ref(),
                two.clips.cat.as_ref(),
            ];
            for clip in clips.into_iter().flatten() {
                if clip.row >= two.rows || clip.frames == 0 || clip.frames > two.columns {
                    return Err("动作超出精灵图".into());
                }
                if !(1.0..=30.0).contains(&clip.fps) {
                    return Err("精灵帧率无效".into());
                }
            }
            expect_png(
                &declared,
                &mut referenced,
                &mut expectations,
                &path,
                two.frame[0] * two.columns,
                two.frame[1] * two.rows,
                "精灵",
            )?;
        }
        if let Some(three) = &sprite.renderers.three {
            validate_renderer_xor(&three.file, &three.builtin, "3D 人物")?;
            if three.clips.is_empty() || three.clips.len() > 32 {
                return Err("3D 人物动画数量无效".into());
            }
            if three.nodes.len() > 64 {
                return Err("3D 人物锚点过多".into());
            }
            let mut names = Vec::new();
            let mut has_idle = false;
            for clip in &three.clips {
                if !clip_name(&clip.name) || !clip.start.is_finite() || !clip.end.is_finite() {
                    return Err("3D 动画片段无效".into());
                }
                if clip.end < clip.start || !(1.0..=60.0).contains(&clip.fps) {
                    return Err("动画片段顺序或帧率无效".into());
                }
                let Some(action) = action_of_clip(clip.name.as_str()) else {
                    return Err("动画片段动作语义未知".into());
                };
                if action == "idle" {
                    has_idle = true;
                }
                names.push(clip.name.clone());
            }
            if !has_idle {
                return Err("3D 人物缺少 idle 动作回退".into());
            }
            let mut anchors = Vec::new();
            for (name, point) in &three.nodes {
                if !node_name(name) || !vec2_unit(*point) {
                    return Err("3D 人物锚点无效".into());
                }
                anchors.push(name.clone());
            }
            if let Some(path) = &three.file {
                let path = safe_relative_path(path).ok_or("模型文件路径不合法")?;
                expect_glb(
                    &declared,
                    &mut referenced,
                    &mut expectations,
                    &path,
                    &names,
                    &anchors,
                    "模型",
                )?;
            }
        }
    }
    let mut used_slots = HashSet::new();
    let mut all_furniture = HashSet::new();
    let mut room_3d_nodes = HashSet::new();
    for room in &manifest.rooms {
        if !safe_id(&room.id) || room.name.is_empty() || room.name.chars().count() > 48 {
            return Err("房间定义无效".into());
        }
        for point in [
            room.anchors.idle,
            room.anchors.walk,
            room.anchors.sit,
            room.anchors.work,
            room.anchors.rest,
            room.anchors.sleep,
        ] {
            if !vec2_unit(point) {
                return Err("房间锚点超出范围".into());
            }
        }
        if room.furniture.len() > 64 || room.variants.is_empty() || room.variants.len() > 8 {
            return Err("房间家具或画风数量无效".into());
        }
        let mut room_furniture = HashSet::new();
        for furniture in &room.furniture {
            if !safe_id(&furniture.id)
                || !FURNITURE_KINDS.contains(&furniture.kind.as_str())
                || !vec2_unit(furniture.anchor)
            {
                return Err("房间家具定义无效".into());
            }
            if !room_furniture.insert(furniture.id.as_str()) {
                return Err("房间家具 ID 重复".into());
            }
            if decl_kinds.get(furniture.id.as_str()) != Some(&furniture.kind.as_str()) {
                return Err("家具槽位未声明或类型不符".into());
            }
            used_slots.insert(furniture.id.clone());
            all_furniture.insert(furniture.id.clone());
            if furniture.renderers.two.is_none() && furniture.renderers.three.is_none() {
                return Err("家具缺少渲染器资源".into());
            }
            if let Some(two) = &furniture.renderers.two {
                let rect = two.rect;
                if rect.iter().any(|v| !in_unit(*v))
                    || rect[0] + rect[2] > 1.0 + f64::EPSILON
                    || rect[1] + rect[3] > 1.0 + f64::EPSILON
                {
                    return Err("家具遮挡超出房间".into());
                }
                if furniture.occludes && (rect[2] <= 0.0 || rect[3] <= 0.0) {
                    return Err("遮挡家具缺少遮挡矩形".into());
                }
            }
            if let Some(three) = &furniture.renderers.three {
                validate_renderer_xor(&three.file, &three.builtin, "3D 家具")?;
                if !vec3_finite(three.position, -100.0, 100.0)
                    || three
                        .rotation
                        .is_some_and(|r| !vec3_finite(r, -100.0, 100.0))
                    || three.scale.is_some_and(|s| !vec3_finite(s, 0.001, 100.0))
                {
                    return Err("3D 家具变换无效".into());
                }
                if let Some(node) = &three.node {
                    if !node_name(node) {
                        return Err("3D 家具锚点无效".into());
                    }
                }
                if let Some(path) = &three.file {
                    let path = safe_relative_path(path).ok_or("家具模型路径不合法")?;
                    let nodes: Vec<String> = three.node.iter().cloned().collect();
                    expect_glb(
                        &declared,
                        &mut referenced,
                        &mut expectations,
                        &path,
                        &[],
                        &nodes,
                        "家具模型",
                    )?;
                }
            }
        }
        let mut variant_styles = HashSet::new();
        for variant in &room.variants {
            if !safe_id(&variant.style)
                || !safe_id(&variant.body)
                || !style_ids.contains(variant.style.as_str())
                || !bodies.contains(variant.body.as_str())
            {
                return Err("房间画风或体型引用缺失".into());
            }
            if !variant_styles.insert(variant.style.as_str()) {
                return Err("房间画风重复".into());
            }
            if variant.renderers.two.is_none() && variant.renderers.three.is_none() {
                return Err("房间缺少渲染器资源".into());
            }
            if let Some(two) = &variant.renderers.two {
                let path = safe_relative_path(&two.file).ok_or("房间图层路径不合法")?;
                if !(64..=2048).contains(&two.size[0]) || !(64..=2048).contains(&two.size[1]) {
                    return Err("房间图层尺寸无效".into());
                }
                expect_png(
                    &declared,
                    &mut referenced,
                    &mut expectations,
                    &path,
                    two.size[0],
                    two.size[1],
                    "房间图层",
                )?;
                if let Some(layers) = &two.layers {
                    if layers.len() > 8 {
                        return Err("房间图层过多".into());
                    }
                    let mut layer_ids = HashSet::new();
                    for layer in layers {
                        if !safe_id(&layer.id)
                            || !layer_ids.insert(layer.id.as_str())
                            || (layer.order != "back" && layer.order != "front")
                            || !(64..=2048).contains(&layer.size[0])
                            || !(64..=2048).contains(&layer.size[1])
                        {
                            return Err("房间分层定义无效".into());
                        }
                        let layer_path =
                            safe_relative_path(&layer.file).ok_or("房间图层路径不合法")?;
                        expect_png(
                            &declared,
                            &mut referenced,
                            &mut expectations,
                            &layer_path,
                            layer.size[0],
                            layer.size[1],
                            "房间图层",
                        )?;
                    }
                }
            }
            if let Some(three) = &variant.renderers.three {
                validate_renderer_xor(&three.file, &three.builtin, "3D 房间")?;
                if three.nodes.len() > 64 {
                    return Err("3D 房间锚点过多".into());
                }
                let mut node_names = Vec::new();
                for (name, point) in &three.nodes {
                    if !node_name(name) || !vec2_unit(*point) {
                        return Err("3D 房间锚点无效".into());
                    }
                    room_3d_nodes.insert(name.as_str());
                    node_names.push(name.clone());
                }
                if let Some(path) = &three.file {
                    let path = safe_relative_path(path).ok_or("房间模型路径不合法")?;
                    expect_glb(
                        &declared,
                        &mut referenced,
                        &mut expectations,
                        &path,
                        &[],
                        &node_names,
                        "房间模型",
                    )?;
                }
            }
        }
    }
    for id in decl_kinds.keys() {
        if !used_slots.contains(*id) {
            return Err("家具槽位没有对应家具".into());
        }
    }
    for interaction in &manifest.interactions {
        if let Some(slot) = &interaction.slot {
            if !scene_ids.contains(slot.as_str()) && !all_furniture.contains(slot) {
                return Err("交互引用缺失".into());
            }
        }
        if let Some(node) = &interaction.node {
            if !node_name(node) || !room_3d_nodes.contains(node.as_str()) {
                return Err("交互锚点未在房间 3D 节点中声明".into());
            }
        }
    }
    for path in declared.keys() {
        if !referenced.contains(*path) {
            return Err(format!("资源包包含未引用的文件：{path}"));
        }
    }
    Ok(expectations)
}

fn validate_files(
    manifest: &Manifest,
    expectations: &Expectations,
    files: &HashMap<String, Vec<u8>>,
) -> Result<()> {
    for declared in &manifest.files {
        let data = files
            .get(&declared.path)
            .ok_or_else(|| format!("资源包缺少文件：{}", declared.path))?;
        if data.len() as u64 != declared.bytes {
            return Err(format!("资源包文件大小不符：{}", declared.path));
        }
        if sha256_hex(data) != declared.sha256 {
            return Err(format!("资源包文件哈希不符：{}", declared.path));
        }
        if declared.mime == "image/png" {
            let (width, height) = validate_png(data)?;
            for (expected_w, expected_h, what) in
                expectations.png.get(&declared.path).into_iter().flatten()
            {
                if width != *expected_w || height != *expected_h {
                    return Err(format!(
                        "{what}尺寸不匹配：{}（{width}×{height}）",
                        declared.path
                    ));
                }
            }
        } else {
            let info = validate_glb(data)?;
            for clip in expectations
                .glb_clips
                .get(&declared.path)
                .into_iter()
                .flatten()
            {
                if !info.animations.contains(clip) {
                    return Err(format!("模型缺少动画片段：{clip}"));
                }
            }
            for node in expectations
                .glb_nodes
                .get(&declared.path)
                .into_iter()
                .flatten()
            {
                if !info.nodes.contains(node) {
                    return Err(format!("模型缺少锚点节点：{node}"));
                }
            }
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// ZIP reader with strict bounds.
// ---------------------------------------------------------------------------

struct ZipEntry {
    name: String,
    method: u16,
    crc: u32,
    compressed: u64,
    uncompressed: u64,
    offset: u64,
}

fn read_entries(bytes: &[u8]) -> Result<Vec<ZipEntry>> {
    if bytes.len() < 22 {
        return Err("资源包文件过短".into());
    }
    let start = bytes.len().saturating_sub(65557);
    let mut end = None;
    for at in (start..=bytes.len() - 22).rev() {
        if u32_at(bytes, at) == Some(0x0605_4b50)
            && u16_at(bytes, at + 20).map(usize::from) == Some(bytes.len() - at - 22)
        {
            end = Some(at);
            break;
        }
    }
    let end = end.ok_or("资源包不是有效的 ZIP 文件")?;
    let disk = u16_at(bytes, end + 4).ok_or("ZIP 目录损坏")?;
    let cd_disk = u16_at(bytes, end + 6).ok_or("ZIP 目录损坏")?;
    let count_disk = u16_at(bytes, end + 8).ok_or("ZIP 目录损坏")? as usize;
    let count = u16_at(bytes, end + 10).ok_or("ZIP 目录损坏")? as usize;
    let cd_size = u32_at(bytes, end + 12).ok_or("ZIP 目录损坏")? as u64;
    let cd_offset = u32_at(bytes, end + 16).ok_or("ZIP 目录损坏")? as u64;
    if disk != 0 || cd_disk != 0 || count_disk != count {
        return Err("不支持分卷 ZIP".into());
    }
    if count == 0xffff || cd_size == 0xffff_ffff || cd_offset == 0xffff_ffff {
        return Err("不支持 ZIP64".into());
    }
    if count == 0 || count > MAX_ENTRIES {
        return Err("资源包文件数量无效或过多".into());
    }
    let mut at = cd_offset as usize;
    let cd_end = at.checked_add(cd_size as usize).ok_or("ZIP 目录损坏")?;
    if cd_end > bytes.len() || cd_end > end {
        return Err("ZIP 目录越界".into());
    }
    let mut entries = Vec::with_capacity(count);
    let mut names = HashSet::new();
    for _ in 0..count {
        if at + 46 > bytes.len() || u32_at(bytes, at) != Some(0x0201_4b50) {
            return Err("资源包目录损坏".into());
        }
        let flags = u16_at(bytes, at + 8).ok_or("ZIP 目录损坏")?;
        let method = u16_at(bytes, at + 10).ok_or("ZIP 目录损坏")?;
        let crc = u32_at(bytes, at + 16).ok_or("ZIP 目录损坏")?;
        let compressed = u32_at(bytes, at + 20).ok_or("ZIP 目录损坏")? as u64;
        let uncompressed = u32_at(bytes, at + 24).ok_or("ZIP 目录损坏")? as u64;
        let name_len = u16_at(bytes, at + 28).ok_or("ZIP 目录损坏")? as usize;
        let extra_len = u16_at(bytes, at + 30).ok_or("ZIP 目录损坏")? as usize;
        let comment_len = u16_at(bytes, at + 32).ok_or("ZIP 目录损坏")? as usize;
        let disk_start = u16_at(bytes, at + 34).ok_or("ZIP 目录损坏")?;
        let external = u32_at(bytes, at + 38).ok_or("ZIP 目录损坏")?;
        let offset = u32_at(bytes, at + 42).ok_or("ZIP 目录损坏")? as u64;
        let name_start = at + 46;
        let name_end = name_start.checked_add(name_len).ok_or("ZIP 目录损坏")?;
        if name_end > bytes.len() {
            return Err("ZIP 目录损坏".into());
        }
        if flags & 0x1 != 0 || flags & 0x40 != 0 {
            return Err("资源包不能包含加密条目".into());
        }
        if disk_start != 0 {
            return Err("不支持分卷 ZIP".into());
        }
        if method != 0 && method != 8 {
            return Err("资源包使用了不支持的压缩方式".into());
        }
        // Unix symlink or any special file type is refused outright.
        if external >> 16 & 0o170000 == 0o120000 {
            return Err("资源包不能包含符号链接".into());
        }
        let name = String::from_utf8(bytes[name_start..name_end].to_vec())
            .map_err(|_| "资源包文件名不是合法文本".to_string())?;
        if name.ends_with('/') || name.contains('\\') || name.is_empty() {
            return Err(format!("资源包包含不允许的路径：{name}"));
        }
        if !names.insert(name.clone()) {
            return Err(format!("资源包包含重复条目：{name}"));
        }
        entries.push(ZipEntry {
            name,
            method,
            crc,
            compressed,
            uncompressed,
            offset,
        });
        at = name_end
            .checked_add(extra_len)
            .and_then(|v| v.checked_add(comment_len))
            .ok_or("ZIP 目录损坏")?;
    }
    if at != cd_end {
        return Err("ZIP 目录长度不符".into());
    }
    Ok(entries)
}

fn read_entry(bytes: &[u8], entry: &ZipEntry) -> Result<Vec<u8>> {
    if entry.uncompressed > MAX_FILE_BYTES {
        return Err(format!("资源包文件过大：{}", entry.name));
    }
    if entry.uncompressed > entry.compressed.saturating_mul(MAX_RATIO) + 1024 {
        return Err(format!("资源包压缩比异常：{}", entry.name));
    }
    let at = usize::try_from(entry.offset).map_err(|_| "资源包条目越界")?;
    if at + 30 > bytes.len() || u32_at(bytes, at) != Some(0x0403_4b50) {
        return Err("资源包条目损坏".into());
    }
    let flags = u16_at(bytes, at + 6).ok_or("资源包条目损坏")?;
    if flags & 0x1 != 0 || flags & 0x40 != 0 {
        return Err("资源包不能包含加密条目".into());
    }
    let method = u16_at(bytes, at + 8).ok_or("资源包条目损坏")?;
    if method != entry.method {
        return Err("资源包条目压缩方式不一致".into());
    }
    let name_len = u16_at(bytes, at + 26).ok_or("资源包条目损坏")? as usize;
    let extra_len = u16_at(bytes, at + 28).ok_or("资源包条目损坏")? as usize;
    let name_start = at + 30;
    let name_end = name_start.checked_add(name_len).ok_or("资源包条目损坏")?;
    let start = name_end.checked_add(extra_len).ok_or("资源包条目损坏")?;
    let compressed = usize::try_from(entry.compressed).map_err(|_| "资源包条目越界")?;
    let end = start.checked_add(compressed).ok_or("资源包条目越界")?;
    if end > bytes.len() || name_end > bytes.len() {
        return Err("资源包条目越界".into());
    }
    if bytes[name_start..name_end] != *entry.name.as_bytes() {
        return Err("资源包条目名称不一致".into());
    }
    let raw = &bytes[start..end];
    let out = match entry.method {
        0 => raw.to_vec(),
        8 => {
            let mut decoded = Vec::new();
            flate2::read::DeflateDecoder::new(raw)
                .take(entry.uncompressed + 1)
                .read_to_end(&mut decoded)
                .map_err(|e| format!("资源包解压失败：{e}"))?;
            decoded
        }
        _ => return Err("资源包使用了不支持的压缩方式".into()),
    };
    if out.len() as u64 != entry.uncompressed {
        return Err(format!("资源包条目长度不符：{}", entry.name));
    }
    if crc32(&out) != entry.crc {
        return Err(format!("资源包条目校验失败：{}", entry.name));
    }
    Ok(out)
}

type PackFileMap = HashMap<String, Vec<u8>>;

// Parses and validates a .pokepack archive without touching the filesystem.
fn parse_pack(bytes: &[u8]) -> Result<(Manifest, Vec<u8>, PackFileMap)> {
    let entries = read_entries(bytes)?;
    let mut manifest_bytes = None;
    let mut files: HashMap<String, Vec<u8>> = HashMap::new();
    let mut total = 0u64;
    for entry in &entries {
        if entry.uncompressed > MAX_FILE_BYTES {
            return Err(format!("资源包文件过大：{}", entry.name));
        }
        total = total
            .checked_add(entry.uncompressed)
            .ok_or("资源包总体积过大")?;
        if total > MAX_TOTAL_BYTES {
            return Err("资源包总体积过大".into());
        }
        if entry.name == "manifest.json" {
            if entry.uncompressed > MAX_MANIFEST_BYTES {
                return Err("资源包清单过大".into());
            }
            manifest_bytes = Some(read_entry(bytes, entry)?);
            continue;
        }
        let path = safe_relative_path(&entry.name)
            .ok_or_else(|| format!("资源包包含不允许的路径：{}", entry.name))?;
        let data = read_entry(bytes, entry)?;
        files.insert(path, data);
    }
    let manifest_bytes = manifest_bytes.ok_or("资源包缺少 manifest.json")?;
    let manifest: Manifest =
        serde_json::from_slice(&manifest_bytes).map_err(|e| format!("资源包清单无法读取：{e}"))?;
    let expectations = validate_manifest(&manifest)?;
    for path in files.keys() {
        if !manifest.files.iter().any(|declared| &declared.path == path) {
            return Err(format!("资源包包含未声明的文件：{path}"));
        }
    }
    validate_files(&manifest, &expectations, &files)?;
    Ok((manifest, manifest_bytes, files))
}

// ---------------------------------------------------------------------------
// Storage in the app data folder.
// ---------------------------------------------------------------------------

fn packs_dir(app_data: &Path) -> PathBuf {
    app_data.join("packs")
}

fn recover_installed(app_data: &Path) -> Vec<InstalledPack> {
    let dir = packs_dir(app_data);
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut packs = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(id) = name.to_str() else { continue };
        if !safe_id(id) || id == RESERVED_ID {
            continue;
        }
        let path = entry.path().join("manifest.json");
        let Ok(bytes) = fs::read(&path) else {
            eprintln!("警告：已安装资源包 {id} 缺少清单，无法恢复。");
            continue;
        };
        if bytes.len() as u64 > MAX_MANIFEST_BYTES {
            eprintln!("警告：已安装资源包 {id} 清单过大，无法恢复。");
            continue;
        }
        match serde_json::from_slice::<Manifest>(&bytes) {
            Ok(manifest) if manifest.id == id => {
                // Directory mtime keeps recovery deterministic across repeated runs.
                let installed_at = entry
                    .metadata()
                    .ok()
                    .and_then(|metadata| metadata.modified().ok())
                    .map(|time| chrono::DateTime::<chrono::Utc>::from(time).to_rfc3339())
                    .unwrap_or_else(|| chrono::Local::now().to_rfc3339());
                packs.push(InstalledPack {
                    id: manifest.id,
                    name: manifest.name,
                    version: manifest.version,
                    enabled: true,
                    installed_at,
                    files: manifest.files.len(),
                });
            }
            Ok(_) => eprintln!("警告：资源包目录 {id} 的清单标识不符，已跳过恢复。"),
            Err(error) => {
                eprintln!("警告：已安装资源包 {id} 清单无法解析（{error}），已跳过恢复。")
            }
        }
    }
    packs.sort_by(|a, b| a.id.cmp(&b.id));
    packs
}

fn read_installed(app_data: &Path, store: &Store) -> Result<Vec<InstalledPack>> {
    let value = store.device(PACKS_KEY)?;
    let Some(value) = value else {
        return Ok(Vec::new());
    };
    match serde_json::from_value::<Vec<InstalledPack>>(value) {
        Ok(packs) => Ok(packs),
        Err(error) => {
            eprintln!("警告：已安装资源包列表损坏（{error}），正在从资源包目录恢复。");
            let recovered = recover_installed(app_data);
            write_installed(store, &recovered)?;
            Ok(recovered)
        }
    }
}

fn write_installed(store: &Store, packs: &[InstalledPack]) -> Result<()> {
    store.set_device(
        PACKS_KEY,
        serde_json::to_value(packs).map_err(|e| e.to_string())?,
    )
}

// Validates the archive and manifest, then installs the pack atomically. An
// invalid pack leaves both the current appearance and the installed list untouched.
pub fn import_pack(app_data: &Path, store: &Store, source: &Path) -> Result<InstalledPack> {
    let metadata = fs::metadata(source).map_err(|e| format!("无法读取资源包：{e}"))?;
    if metadata.len() > MAX_TOTAL_BYTES + MAX_MANIFEST_BYTES + 1024 * 1024 {
        return Err("资源包文件过大".into());
    }
    let bytes = fs::read(source).map_err(|e| format!("无法读取资源包：{e}"))?;
    let (manifest, manifest_bytes, files) = parse_pack(&bytes)?;
    let dir = packs_dir(app_data);
    fs::create_dir_all(&dir).map_err(|e| format!("无法准备资源包目录：{e}"))?;
    let staging = dir.join(format!(".staging-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&staging).map_err(|e| format!("无法准备资源包目录：{e}"))?;
    let target = dir.join(&manifest.id);
    let previous = dir.join(format!(".replaced-{}", uuid::Uuid::new_v4()));
    let mut moved_previous = false;
    let result = (|| -> Result<InstalledPack> {
        fs::write(staging.join("manifest.json"), &manifest_bytes)
            .map_err(|e| format!("无法写入资源包清单：{e}"))?;
        for (path, data) in &files {
            let destination = staging.join(path);
            if let Some(parent) = destination.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("无法写入资源包文件：{e}"))?;
            }
            fs::write(&destination, data).map_err(|e| format!("无法写入资源包文件：{e}"))?;
        }
        if target.exists() {
            fs::rename(&target, &previous).map_err(|e| format!("无法替换旧资源包：{e}"))?;
            moved_previous = true;
        }
        fs::rename(&staging, &target).map_err(|e| format!("无法安装资源包：{e}"))?;
        let pack = InstalledPack {
            id: manifest.id.clone(),
            name: manifest.name.clone(),
            version: manifest.version.clone(),
            enabled: true,
            installed_at: chrono::Local::now().to_rfc3339(),
            files: files.len(),
        };
        let mut installed = read_installed(app_data, store)?;
        installed.retain(|p| p.id != pack.id);
        installed.push(pack.clone());
        write_installed(store, &installed)?;
        Ok(pack)
    })();
    match result {
        Ok(pack) => {
            let _ = fs::remove_dir_all(&staging);
            if moved_previous {
                let _ = fs::remove_dir_all(&previous);
            }
            Ok(pack)
        }
        Err(error) => {
            let _ = fs::remove_dir_all(&staging);
            if moved_previous {
                if target.exists() {
                    let _ = fs::remove_dir_all(&target);
                }
                let _ = fs::rename(&previous, &target);
            }
            Err(error)
        }
    }
}

pub fn uninstall_pack(app_data: &Path, store: &Store, id: &str) -> Result<Vec<InstalledPack>> {
    if !safe_id(id) || id == RESERVED_ID {
        return Err("资源包标识不合法".into());
    }
    let dir = packs_dir(app_data).join(id);
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|e| format!("无法删除资源包：{e}"))?;
    }
    let mut installed = read_installed(app_data, store)?;
    installed.retain(|p| p.id != id);
    write_installed(store, &installed)?;
    Ok(installed)
}

pub fn set_pack_enabled(
    app_data: &Path,
    store: &Store,
    id: &str,
    enabled: bool,
) -> Result<Vec<InstalledPack>> {
    let mut installed = read_installed(app_data, store)?;
    let mut found = false;
    for pack in installed.iter_mut() {
        if pack.id == id {
            pack.enabled = enabled;
            found = true;
        }
    }
    if !found {
        return Err("资源包不存在".into());
    }
    write_installed(store, &installed)?;
    Ok(installed)
}

pub fn installed_packs(app_data: &Path, store: &Store) -> Result<Vec<InstalledPack>> {
    read_installed(app_data, store)
}

fn installed_manifest(app_data: &Path, store: &Store, id: &str) -> Result<Manifest> {
    if !safe_id(id) {
        return Err("资源包标识不合法".into());
    }
    let installed = read_installed(app_data, store)?;
    if !installed.iter().any(|p| p.id == id) {
        return Err("资源包不存在".into());
    }
    let path = packs_dir(app_data).join(id).join("manifest.json");
    let metadata = fs::metadata(&path).map_err(|e| format!("无法读取资源包清单：{e}"))?;
    if metadata.len() > MAX_MANIFEST_BYTES {
        return Err("资源包清单过大".into());
    }
    let bytes = fs::read(&path).map_err(|e| format!("无法读取资源包清单：{e}"))?;
    serde_json::from_slice(&bytes).map_err(|e| format!("资源包清单无法读取：{e}"))
}

pub fn read_pack_manifest(app_data: &Path, store: &Store, id: &str) -> Result<serde_json::Value> {
    installed_manifest(app_data, store, id)?;
    let path = packs_dir(app_data).join(id).join("manifest.json");
    let bytes = fs::read(&path).map_err(|e| format!("无法读取资源包清单：{e}"))?;
    serde_json::from_slice(&bytes).map_err(|e| format!("资源包清单无法读取：{e}"))
}

pub fn read_pack_asset(app_data: &Path, store: &Store, id: &str, path: &str) -> Result<String> {
    let relative = safe_relative_path(path).ok_or("资源包路径不合法")?;
    let manifest = installed_manifest(app_data, store, id)?;
    let declared = manifest
        .files
        .iter()
        .find(|file| file.path == relative)
        .ok_or("资源包未声明该文件")?;
    let file_path = packs_dir(app_data).join(id).join(&relative);
    let metadata = fs::metadata(&file_path).map_err(|e| format!("无法读取资源包文件：{e}"))?;
    if metadata.len() > MAX_FILE_BYTES || metadata.len() != declared.bytes {
        return Err("资源包文件大小不符".into());
    }
    let bytes = fs::read(&file_path).map_err(|e| format!("无法读取资源包文件：{e}"))?;
    if sha256_hex(&bytes) != declared.sha256 {
        return Err("资源包文件哈希不符".into());
    }
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

// The desktop commands. Every pack operation is scoped to the app data folder,
// so an import can never write outside the application directory.
#[tauri::command]
pub fn packs_list(app: AppHandle) -> Result<Vec<InstalledPack>> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    installed_packs(&dir, &app.state::<Store>())
}

#[tauri::command]
pub fn pack_import(app: AppHandle, path: String) -> Result<InstalledPack> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    import_pack(&dir, &app.state::<Store>(), Path::new(&path))
}

#[tauri::command]
pub fn pack_set_enabled(app: AppHandle, id: String, enabled: bool) -> Result<Vec<InstalledPack>> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    set_pack_enabled(&dir, &app.state::<Store>(), &id, enabled)
}

#[tauri::command]
pub fn pack_uninstall(app: AppHandle, id: String) -> Result<Vec<InstalledPack>> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    uninstall_pack(&dir, &app.state::<Store>(), &id)
}

#[tauri::command]
pub fn pack_manifest(app: AppHandle, id: String) -> Result<serde_json::Value> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    read_pack_manifest(&dir, &app.state::<Store>(), &id)
}

#[tauri::command]
pub fn pack_asset(app: AppHandle, id: String, path: String) -> Result<String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    read_pack_asset(&dir, &app.state::<Store>(), &id, &path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::{write::DeflateEncoder, Compression};
    use serde_json::{json, Value};

    type TestAsset = (&'static str, Vec<u8>, &'static str);
    use std::io::Write;

    fn store() -> (tempfile::TempDir, Store) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("life.sqlite3")).unwrap();
        (dir, store)
    }

    fn png(width: u32, height: u32) -> Vec<u8> {
        let mut raw = Vec::new();
        for _ in 0..height {
            raw.push(0);
            raw.extend(std::iter::repeat_n(0u8, (width * 4) as usize));
        }
        let mut encoder = flate2::write::ZlibEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(&raw).unwrap();
        let idat = encoder.finish().unwrap();
        let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
        let mut chunk = |kind: &[u8; 4], data: &[u8]| {
            out.extend_from_slice(&(data.len() as u32).to_be_bytes());
            let mut body = kind.to_vec();
            body.extend_from_slice(data);
            out.extend_from_slice(&body);
            out.extend_from_slice(&crc32(&body).to_be_bytes());
        };
        let mut ihdr = Vec::new();
        ihdr.extend_from_slice(&width.to_be_bytes());
        ihdr.extend_from_slice(&height.to_be_bytes());
        ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
        chunk(b"IHDR", &ihdr);
        chunk(b"IDAT", &idat);
        chunk(b"IEND", &[]);
        out
    }

    fn glb_chunks(animations: &[&str], nodes: &[&str], with_bin: bool) -> Vec<u8> {
        let value = json!({
            "asset": {"version": "2.0"},
            "nodes": nodes.iter().map(|n| json!({"name": n})).collect::<Vec<_>>(),
            "animations": animations
                .iter()
                .map(|n| json!({"name": n, "channels": [], "samplers": []}))
                .collect::<Vec<_>>(),
        });
        let mut json_bytes = serde_json::to_vec(&value).unwrap();
        while json_bytes.len() % 4 != 0 {
            json_bytes.push(b' ');
        }
        let bin = [0u8; 4];
        let mut out = Vec::new();
        out.extend_from_slice(b"glTF");
        out.extend_from_slice(&2u32.to_le_bytes());
        let total =
            12 + 8 + json_bytes.len() as u32 + if with_bin { 8 + bin.len() as u32 } else { 0 };
        out.extend_from_slice(&total.to_le_bytes());
        out.extend_from_slice(&(json_bytes.len() as u32).to_le_bytes());
        out.extend_from_slice(&0x4e4f_534au32.to_le_bytes());
        out.extend_from_slice(&json_bytes);
        if with_bin {
            out.extend_from_slice(&(bin.len() as u32).to_le_bytes());
            out.extend_from_slice(&0x004e_4942u32.to_le_bytes());
            out.extend_from_slice(&bin);
        }
        out
    }

    fn glb(animations: &[&str], nodes: &[&str]) -> Vec<u8> {
        glb_chunks(animations, nodes, true)
    }

    fn base_manifest() -> Value {
        json!({
            "schemaVersion": 2,
            "id": "test.replace",
            "version": "1.0.0",
            "name": "测试替换包",
            "license": "test",
            "people": [{"id": "test.person", "name": "测试人物", "body": "human.standard", "identity": "test.human"}],
            "styles": [{"id": "test.style", "name": "测试画风", "scale": "coarse"}],
            "interactions": [
                {"id": "test.drink", "kind": "drink", "label": "测试喝水", "slot": "test.cup", "anchor": [0.2, 0.7]},
                {"id": "test.exit", "kind": "exit", "label": "测试出门", "anchor": [0.9, 0.9]}
            ],
            "slots": {
                "scene": [{"id": "test.room", "kind": "room"}],
                "furniture": [{"id": "test.cup", "kind": "cup"}]
            },
            "sprites": [{
                "person": "test.person",
                "style": "test.style",
                "body": "human.standard",
                "renderers": {
                    "2d": {
                        "file": "person.png", "frame": [16, 16], "columns": 1, "rows": 1,
                        "transparent": true, "directions": ["right"], "mirrorLeft": true,
                        "anchor": [0.5, 1.0], "seat": [0.5, 0.8],
                        "clips": {"idle": {"row": 0, "frames": 1, "fps": 4}}
                    },
                    "3d": {
                        "file": "person.glb",
                        "clips": [{"name": "idle", "start": 0.0, "end": 1.0, "fps": 6}],
                        "nodes": {"root": [0.5, 1.0]}
                    }
                }
            }],
            "rooms": [{
                "id": "test.room",
                "name": "测试房间",
                "anchors": {
                    "idle": [0.5, 0.8], "walk": [0.5, 0.8], "sit": [0.2, 0.7],
                    "work": [0.2, 0.7], "rest": [0.8, 0.8], "sleep": [0.8, 0.8]
                },
                "furniture": [{
                    "id": "test.cup", "kind": "cup", "anchor": [0.2, 0.7], "occludes": false,
                    "renderers": {
                        "2d": {"rect": [0.0, 0.0, 0.0, 0.0]},
                        "3d": {"file": "cup.glb", "position": [0.0, 0.0, 0.0], "node": "liquid"}
                    }
                }],
                "variants": [{
                    "style": "test.style", "body": "human.standard",
                    "renderers": {
                        "2d": {"file": "room.png", "size": [64, 64]},
                        "3d": {"file": "room.glb", "nodes": {"root": [0.5, 0.5]}}
                    }
                }]
            }],
            "files": []
        })
    }

    fn with_files(mut manifest: Value) -> (Value, Vec<TestAsset>) {
        let assets: Vec<TestAsset> = vec![
            ("person.png", png(16, 16), "image/png"),
            ("room.png", png(64, 64), "image/png"),
            ("person.glb", glb(&["idle"], &["root"]), "model/gltf-binary"),
            ("room.glb", glb(&[], &["root"]), "model/gltf-binary"),
            ("cup.glb", glb(&[], &["liquid"]), "model/gltf-binary"),
        ];
        let entries: Vec<Value> = assets
            .iter()
            .map(|(path, data, mime)| {
                json!({"path": path, "sha256": sha256_hex(data), "bytes": data.len(), "mime": mime})
            })
            .collect();
        manifest["files"] = Value::Array(entries);
        (manifest, assets)
    }

    // Builds a ZIP with explicit uncompressed entries; [flags] controls encryption etc.
    fn zip_raw(entries: &[(String, Vec<u8>, u32, u16)]) -> Vec<u8> {
        let mut out = Vec::new();
        let mut central = Vec::new();
        for (name, data, external, flags) in entries {
            let offset = out.len() as u32;
            let mut deflated = DeflateEncoder::new(Vec::new(), Compression::default());
            deflated.write_all(data).unwrap();
            let compressed = deflated.finish().unwrap();
            let (method, body) = if compressed.len() < data.len() {
                (8u16, compressed)
            } else {
                (0u16, data.clone())
            };
            let crc = crc32(data);
            out.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
            out.extend_from_slice(&20u16.to_le_bytes());
            out.extend_from_slice(&flags.to_le_bytes());
            out.extend_from_slice(&method.to_le_bytes());
            out.extend_from_slice(&0u16.to_le_bytes());
            out.extend_from_slice(&0u16.to_le_bytes());
            out.extend_from_slice(&crc.to_le_bytes());
            out.extend_from_slice(&(body.len() as u32).to_le_bytes());
            out.extend_from_slice(&(data.len() as u32).to_le_bytes());
            out.extend_from_slice(&(name.len() as u16).to_le_bytes());
            out.extend_from_slice(&0u16.to_le_bytes());
            out.extend_from_slice(name.as_bytes());
            out.extend_from_slice(&body);
            central.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
            central.extend_from_slice(&20u16.to_le_bytes());
            central.extend_from_slice(&20u16.to_le_bytes());
            central.extend_from_slice(&flags.to_le_bytes());
            central.extend_from_slice(&method.to_le_bytes());
            central.extend_from_slice(&0u16.to_le_bytes());
            central.extend_from_slice(&0u16.to_le_bytes());
            central.extend_from_slice(&crc.to_le_bytes());
            central.extend_from_slice(&(body.len() as u32).to_le_bytes());
            central.extend_from_slice(&(data.len() as u32).to_le_bytes());
            central.extend_from_slice(&(name.len() as u16).to_le_bytes());
            central.extend_from_slice(&0u16.to_le_bytes());
            central.extend_from_slice(&0u16.to_le_bytes());
            central.extend_from_slice(&0u16.to_le_bytes());
            central.extend_from_slice(&0u16.to_le_bytes());
            central.extend_from_slice(&external.to_le_bytes());
            central.extend_from_slice(&offset.to_le_bytes());
            central.extend_from_slice(name.as_bytes());
        }
        let cd_offset = out.len() as u32;
        let count = entries.len() as u16;
        out.extend_from_slice(&central);
        out.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&count.to_le_bytes());
        out.extend_from_slice(&count.to_le_bytes());
        out.extend_from_slice(&(central.len() as u32).to_le_bytes());
        out.extend_from_slice(&cd_offset.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out
    }

    fn raw_entries(
        manifest: &Value,
        assets: &[(&str, Vec<u8>, &str)],
    ) -> Vec<(String, Vec<u8>, u32, u16)> {
        let mut entries = vec![(
            "manifest.json".to_string(),
            serde_json::to_vec_pretty(manifest).unwrap(),
            0u32,
            0u16,
        )];
        for (path, data, _) in assets {
            entries.push(((*path).to_string(), data.clone(), 0, 0));
        }
        entries
    }

    fn zip(manifest: &Value, assets: &[(&str, Vec<u8>, &str)]) -> Vec<u8> {
        zip_raw(&raw_entries(manifest, assets))
    }

    fn write_archive(dir: &Path, name: &str, bytes: &[u8]) -> PathBuf {
        let path = dir.join(name);
        fs::write(&path, bytes).unwrap();
        path
    }

    fn valid_archive() -> Vec<u8> {
        let (manifest, assets) = with_files(base_manifest());
        zip(&manifest, &assets)
    }

    #[test]
    fn imports_valid_pack_persists_and_uninstalls() {
        let (dir, store) = store();
        let source = write_archive(dir.path(), "valid.pokepack", &valid_archive());
        let app_data = dir.path().join("app");
        let pack = import_pack(&app_data, &store, &source).unwrap();
        assert_eq!(pack.id, "test.replace");
        assert!(pack.enabled);
        assert_eq!(pack.files, 5);
        assert!(app_data.join("packs/test.replace/manifest.json").exists());
        assert_eq!(installed_packs(&app_data, &store).unwrap().len(), 1);
        let manifest = read_pack_manifest(&app_data, &store, "test.replace").unwrap();
        assert_eq!(manifest["id"], "test.replace");
        let encoded = read_pack_asset(&app_data, &store, "test.replace", "person.png").unwrap();
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .unwrap();
        assert_eq!(validate_png(&bytes).unwrap(), (16, 16));
        assert!(read_pack_asset(&app_data, &store, "test.replace", "../escape.png").is_err());
        assert!(read_pack_asset(&app_data, &store, "test.replace", "room.glb").is_ok());
        // Disable, then restart: the installed list is persisted in the store.
        let disabled = set_pack_enabled(&app_data, &store, "test.replace", false).unwrap();
        assert!(!disabled[0].enabled);
        drop(store);
        let reopened = Store::open(&dir.path().join("life.sqlite3")).unwrap();
        assert_eq!(installed_packs(&app_data, &reopened).unwrap(), disabled);
        let remaining = uninstall_pack(&app_data, &reopened, "test.replace").unwrap();
        assert!(remaining.is_empty());
        assert!(!app_data.join("packs/test.replace").exists());
    }

    #[test]
    fn external_fixture_archive_imports() {
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../fixtures/pokepack/test-replace.pokepack");
        let (dir, store) = store();
        let app_data = dir.path().join("app");
        let pack = import_pack(&app_data, &store, &fixture).unwrap();
        assert_eq!(pack.id, "test.replace");
        assert!(app_data.join("packs/test.replace/manifest.json").exists());
        let manifest = read_pack_manifest(&app_data, &store, "test.replace").unwrap();
        assert!(manifest["people"]
            .as_array()
            .unwrap()
            .iter()
            .any(|p| p["id"] == "test.person"));
    }

    #[test]
    fn invalid_packs_are_rejected_and_leave_state_untouched() {
        let (dir, store) = store();
        let app_data = dir.path().join("app");
        let valid = write_archive(dir.path(), "valid.pokepack", &valid_archive());
        import_pack(&app_data, &store, &valid).unwrap();
        let installed = installed_packs(&app_data, &store).unwrap();
        let installed_manifest =
            fs::read(app_data.join("packs/test.replace/manifest.json")).unwrap();

        let reject = |name: &str, manifest: Value, assets: Vec<TestAsset>| {
            let source = write_archive(dir.path(), name, &zip(&manifest, &assets));
            assert!(
                import_pack(&app_data, &store, &source).is_err(),
                "{name} must be rejected"
            );
            assert_eq!(
                installed_packs(&app_data, &store).unwrap(),
                installed,
                "{name} list changed"
            );
            assert_eq!(
                fs::read(app_data.join("packs/test.replace/manifest.json")).unwrap(),
                installed_manifest,
                "{name} replaced installed files"
            );
        };

        let (mut manifest, assets) = with_files(base_manifest());
        manifest["schemaVersion"] = json!(1);
        reject("schema.pokepack", manifest, assets);

        let (mut manifest, assets) = with_files(base_manifest());
        manifest["id"] = json!("official.home");
        reject("reserved.pokepack", manifest, assets);

        let (mut manifest, assets) = with_files(base_manifest());
        manifest["files"][0]["sha256"] = json!("a".repeat(64));
        reject("hash.pokepack", manifest, assets);

        let (mut manifest, assets) = with_files(base_manifest());
        manifest["files"][0]["path"] = json!("../escape.png");
        reject("traversal.pokepack", manifest, assets);

        let (mut manifest, assets) = with_files(base_manifest());
        manifest["files"] = json!(manifest["files"].as_array().unwrap()[1..]);
        reject("missing.pokepack", manifest, assets);

        let (mut manifest, assets) = with_files(base_manifest());
        manifest["sprites"][0]["renderers"]["2d"]["file"] = json!("run.js");
        reject("script.pokepack", manifest, assets);

        let (mut manifest, assets) = with_files(base_manifest());
        manifest["sprites"][0]["renderers"]["3d"]["clips"] =
            json!([{"name": "walk", "start": 0.0, "end": 1.0, "fps": 6}]);
        reject("no-idle.pokepack", manifest, assets);

        let (mut manifest, assets) = with_files(base_manifest());
        manifest["sprites"][0]["renderers"]["3d"]["builtin"] = json!("evil-v1");
        reject("builtin.pokepack", manifest, assets);

        let (manifest, assets) = with_files(base_manifest());
        let mut broken = assets.clone();
        broken[0].1 = b"not a png".to_vec();
        let mut manifest = manifest;
        manifest["files"][0]["sha256"] = json!(sha256_hex(&broken[0].1));
        manifest["files"][0]["bytes"] = json!(broken[0].1.len());
        reject("bad-png.pokepack", manifest, broken);

        let (manifest, assets) = with_files(base_manifest());
        let mut resized = assets.clone();
        resized[0].1 = png(32, 16);
        let mut manifest = manifest;
        manifest["files"][0]["sha256"] = json!(sha256_hex(&resized[0].1));
        manifest["files"][0]["bytes"] = json!(resized[0].1.len());
        reject("size-mismatch.pokepack", manifest, resized);

        let (manifest, mut assets) = with_files(base_manifest());
        assets.push(("extra.png", png(16, 16), "image/png"));
        reject("undeclared.pokepack", manifest, assets);

        let (mut manifest, mut assets) = with_files(base_manifest());
        manifest["sprites"][0]["renderers"]["3d"]["file"] = json!("person.png");
        manifest["files"][2]["mime"] = json!("image/png");
        reject("mime.pokepack", manifest, std::mem::take(&mut assets));
    }

    #[test]
    fn unsupported_zip_structure_is_rejected() {
        let (dir, store) = store();
        let app_data = dir.path().join("app");
        let (manifest, assets) = with_files(base_manifest());
        let reject = |name: &str, bytes: Vec<u8>| {
            let source = write_archive(dir.path(), name, &bytes);
            assert!(
                import_pack(&app_data, &store, &source).is_err(),
                "{name} must be rejected"
            );
            assert!(installed_packs(&app_data, &store).unwrap().is_empty());
        };
        reject("plain.pokepack", b"hello".to_vec());
        // Unix symlink entry.
        let mut entries = raw_entries(&manifest, &assets);
        entries[1].2 = 0o120000 << 16;
        reject("symlink.pokepack", zip_raw(&entries));
        // Encrypted entry flag.
        let mut entries = raw_entries(&manifest, &assets);
        entries[1].3 = 1;
        reject("encrypted.pokepack", zip_raw(&entries));
        // Duplicate archive entry names.
        let mut entries = raw_entries(&manifest, &assets);
        entries.push(entries[1].clone());
        reject("duplicate.pokepack", zip_raw(&entries));
        // Traversal and script names.
        let mut entries = raw_entries(&manifest, &assets);
        entries.push(("../evil.png".to_string(), png(16, 16), 0, 0));
        reject("traversal.pokepack", zip_raw(&entries));
        let mut entries = raw_entries(&manifest, &assets);
        entries.push(("run.js".to_string(), b"alert(1)".to_vec(), 0, 0));
        reject("script.pokepack", zip_raw(&entries));
        // Directory entries are not allowed.
        let mut entries = raw_entries(&manifest, &assets);
        entries.push(("folder/".to_string(), Vec::new(), 0, 0));
        reject("directory.pokepack", zip_raw(&entries));
        // Missing manifest.
        let mut entries = raw_entries(&manifest, &assets);
        entries.remove(0);
        reject("no-manifest.pokepack", zip_raw(&entries));
    }

    #[test]
    fn png_and_glb_validators_reject_corruption() {
        let mut image = png(16, 16);
        let last = image.len() - 20;
        image[last] ^= 0xff;
        assert!(validate_png(&image).is_err());
        let mut model = glb(&["idle"], &["root"]);
        model[4] = 9;
        assert!(validate_glb(&model).is_err());
        assert!(validate_glb(&glb(&["idle"], &["root"]))
            .unwrap()
            .animations
            .contains("idle"));
    }

    #[test]
    fn glb_without_bin_chunk_is_rejected() {
        let json_only = glb_chunks(&["idle"], &["root"], false);
        let error = validate_glb(&json_only).unwrap_err();
        assert!(error.contains("BIN"), "unexpected error: {error}");

        // The archive importer rejects the same JSON-only model end to end.
        let (mut manifest, mut assets) = with_files(base_manifest());
        assets[2].1 = json_only.clone();
        manifest["files"][2]["sha256"] = json!(sha256_hex(&json_only));
        manifest["files"][2]["bytes"] = json!(json_only.len());
        let (dir, store) = store();
        let app_data = dir.path().join("app");
        let source = write_archive(dir.path(), "json-only.pokepack", &zip(&manifest, &assets));
        assert!(import_pack(&app_data, &store, &source).is_err());
        assert!(installed_packs(&app_data, &store).unwrap().is_empty());
    }

    #[test]
    fn corrupt_installed_list_is_recovered_from_pack_directories() {
        let (dir, store) = store();
        let app_data = dir.path().join("app");
        let source = write_archive(dir.path(), "valid.pokepack", &valid_archive());
        let imported = import_pack(&app_data, &store, &source).unwrap();
        // A schema-broken value used to be swallowed by unwrap_or_default(),
        // silently hiding every installed pack.
        store
            .set_device(PACKS_KEY, json!({"broken": true}))
            .unwrap();
        let recovered = installed_packs(&app_data, &store).unwrap();
        assert_eq!(recovered.len(), 1);
        assert_eq!(recovered[0].id, imported.id);
        assert_eq!(recovered[0].name, imported.name);
        assert_eq!(recovered[0].version, imported.version);
        assert_eq!(recovered[0].files, imported.files);
        assert!(recovered[0].enabled);
        assert!(app_data.join("packs/test.replace/manifest.json").exists());
        // The recovered list is written back, so the next read is stable.
        assert_eq!(installed_packs(&app_data, &store).unwrap(), recovered);
        // A malformed entry array is recovered the same way.
        store.set_device(PACKS_KEY, json!([{"id": 1}])).unwrap();
        assert_eq!(installed_packs(&app_data, &store).unwrap(), recovered);
    }
}
