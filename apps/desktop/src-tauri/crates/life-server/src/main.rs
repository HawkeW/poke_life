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
            println!("Listening on {address}");
            life_server::serve(listener, &path, shutdown_signal())
                .await
                .expect("server stopped");
        }
        _ => {
            eprintln!("usage: life-server [add-user NAME]");
            std::process::exit(2)
        }
    }
}

async fn shutdown_signal() {
    let interrupt = async {
        tokio::signal::ctrl_c()
            .await
            .expect("install interrupt handler")
    };
    #[cfg(unix)]
    let terminate = async {
        tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("install terminate handler")
            .recv()
            .await;
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! { _=interrupt=>{}, _=terminate=>{} }
    println!("Stopping: draining requests and closing update connections");
}
