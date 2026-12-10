use chrono::{Local, Utc};
use rquickjs::{Context, Function, Runtime};
use serde_json::{json, Value};
use std::{
    cell::RefCell,
    rc::Rc,
    time::{Duration, Instant},
};

pub fn clock_snapshot() -> Value {
    let now = Local::now();
    json!({"local":now.to_rfc3339(),"utc":now.with_timezone(&Utc).to_rfc3339(),"weekday":now.format("%A").to_string(),"offsetSeconds":now.offset().local_minus_utc(),"unixMilliseconds":now.timestamp_millis(),"source":"Host system clock"})
}
pub fn clock_prompt() -> String {
    format!("\nCurrent date and time, read from the host clock for THIS request: {}. Use this clock for today/now; training data is not a live source. Internet facts require successful live tools or supplied dated references. The host clock may be wrong if the device is misconfigured.\n",clock_snapshot())
}
#[tauri::command]
pub fn agent_clock() -> Value {
    clock_snapshot()
}

pub fn run_javascript(code: &str) -> Result<Value, String> {
    if code.trim().is_empty() || code.len() > 16000 {
        return Err("Use JavaScript between 1 and 16,000 bytes.".into());
    }
    let runtime = Runtime::new().map_err(|e| e.to_string())?;
    runtime.set_memory_limit(32 * 1024 * 1024);
    runtime.set_max_stack_size(256 * 1024);
    let deadline = Instant::now() + Duration::from_secs(2);
    runtime.set_interrupt_handler(Some(Box::new(move || Instant::now() >= deadline)));
    let context = Context::full(&runtime).map_err(|e| e.to_string())?;
    let logs = Rc::new(RefCell::new(String::new()));
    let passed = Rc::new(RefCell::new(0u32));
    let failed = Rc::new(RefCell::new(0u32));
    let mut error = None;
    let mut output = None;
    context.with(|ctx| -> Result<(),String> {
        let log=logs.clone();
        ctx.globals().set("__defrag_log",Function::new(ctx.clone(),move|text:String|{
            let mut value=log.borrow_mut();
            if value.len()<6000 {let remaining=6000-value.len();value.extend(text.chars().take(remaining));value.push('\n');}
        }).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
        let good=passed.clone();let bad=failed.clone();
        ctx.globals().set("__defrag_assert",Function::new(ctx.clone(),move|condition:bool|{
            if condition {*good.borrow_mut()+=1;}else{*bad.borrow_mut()+=1;} condition
        }).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
        let script=format!(r#"(()=>{{
          const log=globalThis.__defrag_log,check=globalThis.__defrag_assert;
          delete globalThis.__defrag_log;delete globalThis.__defrag_assert;
          const console=Object.freeze({{log:(...v)=>log(v.map(x=>typeof x==='string'?x:JSON.stringify(x)).join(' '))}});
          const assert=(condition,message='Assertion failed')=>{{if(!check(!!condition))throw new Error(message);}};
          const result=(new Function('assert','console',{}))(assert,console);
          if(result && typeof result.then==='function')throw new Error('Use synchronous JavaScript; asynchronous jobs are not executed.');
          const encoded=JSON.stringify({{result:result===undefined?null:result}});
          return encoded.length<=6000?encoded:JSON.stringify({{result:'Result exceeded 6,000 characters. Print a smaller result.'}});
        }})()"#,serde_json::to_string(code).map_err(|e|e.to_string())?);
        match ctx.eval::<String,_>(script) {
            Ok(text)=>output=serde_json::from_str::<Value>(&text).ok(),
            Err(e)=>{
                let exception=ctx.catch();
                error=Some(exception.as_exception().and_then(|x|x.message()).unwrap_or_else(||e.to_string()));
            }
        }
        Ok(())
    })?;
    let result = json!({"runtime":"QuickJS","ok":error.is_none() && *failed.borrow()==0,"result":output.and_then(|v|v.get("result").cloned()),"stdout":logs.borrow().clone(),"assertionsPassed":*passed.borrow(),"assertionsFailed":*failed.borrow(),"error":error,"limits":{"milliseconds":2000,"memoryMb":32},"executedAt":Utc::now().to_rfc3339()});
    Ok(result)
}
#[tauri::command]
pub async fn agent_javascript(code: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || run_javascript(&code))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub fn agent_host_info(app: tauri::AppHandle) -> Result<Value, String> {
    use tauri::Manager;
    let device = serde_json::to_value(crate::device::detect(
        &app.path()
            .app_local_data_dir()
            .map_err(|e| e.to_string())?
            .join("models"),
    ))
    .map_err(|e| e.to_string())?;
    Ok(
        json!({"os":device["os"],"osVersion":device["osVersion"],"cpu":device["cpu"],"architecture":device["architecture"],"logicalThreads":device["cores"],"totalRamBytes":device["totalRam"],"availableRamBytes":device["availableRam"],"javascript":"Embedded QuickJS; synchronous code, no host imports, shell, filesystem or network bindings"}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn clock_is_current_and_has_explicit_offset() {
        let clock = clock_snapshot();
        assert!(
            (Utc::now().timestamp_millis() - clock["unixMilliseconds"].as_i64().unwrap()).abs()
                < 2000
        );
        assert!(clock["local"].as_str().unwrap().contains('T'));
    }
    #[test]
    fn javascript_checks_results_and_has_no_host_bindings() {
        let result=run_javascript("const sum=[1,2,3].reduce((a,b)=>a+b,0); assert(sum===6);assert(typeof fetch==='undefined' && typeof process==='undefined' && typeof require==='undefined');console.log(sum);return sum;").unwrap();
        assert_eq!(result["result"], 6);
        assert_eq!(result["assertionsPassed"], 2);
        assert_eq!(result["ok"], true);
        let result = run_javascript("try {assert(false,'wrong')} catch {} return 1;").unwrap();
        assert_eq!(result["ok"], false);
        assert_eq!(result["assertionsFailed"], 1);
    }
    #[test]
    fn javascript_interrupts_infinite_loops() {
        let started = Instant::now();
        let result = run_javascript("while(true){}").unwrap();
        assert_eq!(result["ok"], false);
        assert!(started.elapsed() < Duration::from_secs(5));
    }
}
