mod growth;
mod tasks;

use chrono::Local;
use life_store::store::{Result, Store};
use serde_json::{json, Value};
use std::{
    env, fs,
    io::{self, Read},
    path::PathBuf,
    process::ExitCode,
};
use tasks::{Action, Template};

const HELP: &str = "Poke Life · 小满日常
poke-life task create --file <任务.json|-> [--request-id ID]
poke-life task list [--today]
poke-life task complete <任务ID> [--request-id ID]
poke-life task progress <任务ID> --add <增量> [--request-id ID]
poke-life character status
poke-life skill list

所有命令支持 --json。--today 包含今天已完成的任务。
--file - 读取 UTF-8 标准输入。计次和分钟进度允许用负数更正。
同一写入操作重试时沿用 --request-id，新操作使用新标识。
使用 --version 查看版本。";

fn template(path: &str) -> Result<Template> {
    let reader: Box<dyn Read> = if path == "-" {
        Box::new(io::stdin())
    } else {
        Box::new(fs::File::open(path).map_err(|e| format!("无法读取 {path} · {e}"))?)
    };
    let mut bytes = vec![];
    reader
        .take(65537)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() > 65536 {
        return Err("任务文件不能超过 64 KiB".into());
    }
    Template::parse(std::str::from_utf8(&bytes).map_err(|_| "任务文件须为 UTF-8")?)
}
fn open() -> Result<Store> {
    let dir = match env::var_os("POKE_LIFE_DATA_DIR") {
        Some(d) if !d.is_empty() => PathBuf::from(d),
        Some(_) => return Err("POKE_LIFE_DATA_DIR 不能为空".into()),
        None => dirs::data_dir()
            .ok_or("找不到应用数据目录")?
            .join("com.hawkew.pokelife"),
    };
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Store::open(&dir.join("life.sqlite3"))
}
fn sync_local(store: &Store) -> Option<String> {
    if store
        .binding()
        .ok()
        .flatten()
        .is_none_or(|b| b.session.is_none())
    {
        return None;
    }
    match tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    {
        Ok(rt) => rt.block_on(life_store::sync::synchronize(store)).err(),
        Err(e) => Some(e.to_string()),
    }
}
fn sync_status(store: &Store, result: &mut Value, error: Option<String>) -> Result<()> {
    result["sync"] = json!({"pending":store.pending()?+store.task_pending()?,"error":error});
    Ok(())
}

fn run(mut args: Vec<String>) -> Result<Value> {
    let mut request = None;
    if let Some(i) = args.iter().position(|s| s == "--request-id") {
        args.remove(i);
        if i >= args.len() {
            return Err("缺少请求标识".into());
        }
        let key = args.remove(i);
        if key.is_empty()
            || key.len() > 128
            || key.starts_with('-')
            || !key
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_.:".contains(&b))
        {
            return Err("请求标识须为 1–128 位英文字母、数字或 -_.:".into());
        }
        request = Some(key);
    }
    let parts: Vec<_> = args.iter().map(String::as_str).collect();
    let day = Local::now().date_naive().to_string();
    let action = match parts.as_slice() {
        ["task", "create", "--file", path] => Action::Create(template(path)?),
        ["task", "list"] | ["task", "list", "--today"] if request.is_none() => Action::List {
            today: parts.len() == 3,
        },
        ["task", "complete", id] => Action::Complete(id.to_string()),
        ["task", "progress", id, "--add", amount] => {
            let amount = amount.parse::<i32>().map_err(|_| "增量必须是非零整数")?;
            if amount == 0 {
                return Err("增量必须是非零整数".into());
            }
            Action::Progress(id.to_string(), amount)
        }
        ["character", "status"] | ["skill", "list"] if request.is_none() => {
            let store = open()?;
            let error = sync_local(&store);
            let mut result = growth::describe(&store.snapshot()?, &day, parts[0] == "skill")?;
            sync_status(&store, &mut result, error)?;
            return Ok(result);
        }
        _ => return Err("命令或参数无效，请运行 poke-life --help".into()),
    };
    let command = json!(action);
    let store = open()?;
    let _ = sync_local(&store);
    let mut result = store.edit_tasks(
        &day,
        request.as_deref().map(|id| (id, &command)),
        |tasks, library| action.apply(&day, tasks, library),
    )?;
    let error = sync_local(&store);
    sync_status(&store, &mut result, error)?;
    Ok(result)
}

fn main() -> ExitCode {
    let mut args: Vec<_> = env::args().skip(1).collect();
    let compact = args.iter().any(|s| s == "--json");
    args.retain(|s| s != "--json");
    if args.is_empty() || args == ["--help"] || args == ["-h"] || args == ["help"] {
        if compact {
            println!("{}", json!({"help":HELP}));
        } else {
            println!("{HELP}");
        }
        return ExitCode::SUCCESS;
    }
    if args == ["--version"] {
        let version = env!("CARGO_PKG_VERSION");
        if compact {
            println!("{}", json!({"version":version}));
        } else {
            println!("poke-life {version}");
        }
        return ExitCode::SUCCESS;
    }
    match run(args) {
        Ok(value) => {
            if compact {
                println!("{value}");
            } else {
                println!("{value:#}");
            }
            ExitCode::SUCCESS
        }
        Err(error) => {
            if compact {
                eprintln!("{}", json!({"error":error}));
            } else {
                eprintln!("{error}");
            }
            ExitCode::FAILURE
        }
    }
}
