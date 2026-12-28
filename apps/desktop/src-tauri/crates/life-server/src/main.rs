use std::{env, path::PathBuf};
#[tokio::main]
async fn main() {
    let path =
        PathBuf::from(env::var_os("LIFE_DB").unwrap_or_else(|| "life-server.sqlite3".into()));
    let args: Vec<_> = env::args().skip(1).collect();
    match args.as_slice() {
        [cmd, name] if cmd == "add-user" => {
            let pass = if let Some(file) = env::var_os("LIFE_PASSWORD_FILE") {
                std::fs::read_to_string(file)
                    .expect("read password file")
                    .trim_end_matches(['\r', '\n'])
                    .to_owned()
            } else {
                rpassword::prompt_password("Password (12-256 bytes): ").expect("password input")
            };
            life_server::add_user(&path, name, &pass).expect("cannot create account");
            println!("Created {name}");
        }
        [] => {
            let address = env::var("LIFE_LISTEN").unwrap_or("127.0.0.1:3840".into());
            let listener = tokio::net::TcpListener::bind(&address).await.expect("bind");
            let router = life_server::router(&path).expect("open server database");
            println!("Listening on {address}");
            axum::serve(listener, router).await.expect("server stopped");
        }
        _ => {
            eprintln!("usage: life-server [add-user NAME]");
            std::process::exit(2)
        }
    }
}
