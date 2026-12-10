use rusqlite::{params, Connection};
use serde::Serialize;
use std::collections::HashSet;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentMatch {
    pub document_id: String,
    pub title: String,
    pub page: i64,
    pub excerpt: String,
    pub status: String,
}
pub fn initialize(db: &Connection) -> rusqlite::Result<()> {
    let transaction = db.unchecked_transaction()?;
    let existed: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE name='chunks_fts')",
        [],
        |r| r.get(0),
    )?;
    db.execute_batch("CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(text,content='chunks',content_rowid='id',tokenize='unicode61');
    CREATE TRIGGER IF NOT EXISTS chunks_search_insert AFTER INSERT ON chunks BEGIN INSERT INTO chunks_fts(rowid,text) VALUES(new.id,new.text); END;
    CREATE TRIGGER IF NOT EXISTS chunks_search_delete AFTER DELETE ON chunks BEGIN INSERT INTO chunks_fts(chunks_fts,rowid,text) VALUES('delete',old.id,old.text); END;
    CREATE TRIGGER IF NOT EXISTS chunks_search_update AFTER UPDATE ON chunks BEGIN INSERT INTO chunks_fts(chunks_fts,rowid,text) VALUES('delete',old.id,old.text); INSERT INTO chunks_fts(rowid,text) VALUES(new.id,new.text); END;")?;
    if !existed {
        db.execute("INSERT INTO chunks_fts(chunks_fts) VALUES('rebuild')", [])?;
    }
    transaction.commit()
}
fn like_literal(query: &str) -> String {
    format!(
        "%{}%",
        query
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_")
    )
}
pub fn lookup(db: &Connection, query: &str) -> Result<Vec<DocumentMatch>, String> {
    let query = query.trim();
    if query.chars().count() < 2 {
        return Ok(vec![]);
    }
    if query.chars().count() > 200 {
        return Err("Keep search terms within 200 characters.".into());
    }
    let mut result = vec![];
    let mut seen = HashSet::new();
    let pattern = like_literal(query);
    let mut names=db.prepare("SELECT id,name,status FROM documents WHERE name LIKE ? ESCAPE '\\' ORDER BY added DESC LIMIT 12").map_err(|e|e.to_string())?;
    let rows = names
        .query_map([&pattern], |r| {
            Ok(DocumentMatch {
                document_id: r.get(0)?,
                title: r.get(1)?,
                status: r.get(2)?,
                page: 0,
                excerpt: "Document title match".into(),
            })
        })
        .map_err(|e| e.to_string())?;
    for row in rows {
        let item = row.map_err(|e| e.to_string())?;
        seen.insert(item.document_id.clone());
        result.push(item);
    }
    let expression = query
        .split_whitespace()
        .filter(|word| word.chars().any(char::is_alphanumeric))
        .take(8)
        .map(|word| format!("\"{}\"*", word.replace('"', "\"\"")))
        .collect::<Vec<_>>()
        .join(" AND ");
    if !expression.is_empty() {
        let mut statement=db.prepare("SELECT d.id,d.name,c.page,snippet(chunks_fts,0,'','','…',38),d.status FROM chunks_fts JOIN chunks c ON c.id=chunks_fts.rowid JOIN documents d ON d.id=c.document_id WHERE chunks_fts MATCH ? AND d.status='ready' ORDER BY bm25(chunks_fts) LIMIT 80").map_err(|e|e.to_string())?;
        let rows = statement
            .query_map([expression], |r| {
                Ok(DocumentMatch {
                    document_id: r.get(0)?,
                    title: r.get(1)?,
                    page: r.get(2)?,
                    excerpt: r.get(3)?,
                    status: r.get(4)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            let item = row.map_err(|e| e.to_string())?;
            if seen.insert(item.document_id.clone()) {
                result.push(item);
            } else if let Some(existing) = result
                .iter_mut()
                .find(|r| r.document_id == item.document_id && r.excerpt == "Document title match")
            {
                *existing = item;
            }
            if result.len() >= 12 {
                break;
            }
        }
    }
    // Literal substring fallback covers punctuation and text that unicode61 treats as one CJK token.
    if result.len() < 12 {
        let mut statement=db.prepare("SELECT d.id,d.name,c.page,c.text,d.status FROM chunks c JOIN documents d ON d.id=c.document_id WHERE c.text LIKE ? ESCAPE '\\' AND d.status='ready' LIMIT 80").map_err(|e|e.to_string())?;
        let rows = statement
            .query_map(params![pattern], |r| {
                Ok(DocumentMatch {
                    document_id: r.get(0)?,
                    title: r.get(1)?,
                    page: r.get(2)?,
                    excerpt: r.get(3)?,
                    status: r.get(4)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            let item = row.map_err(|e| e.to_string())?;
            if seen.insert(item.document_id.clone()) {
                result.push(item);
            }
            if result.len() >= 12 {
                break;
            }
        }
    }
    result.truncate(12);
    Ok(result)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn migration_prefix_search_and_delete_stay_in_sync() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("PRAGMA foreign_keys=ON;CREATE TABLE documents(id TEXT PRIMARY KEY,name TEXT,status TEXT,added INTEGER);CREATE TABLE chunks(id INTEGER PRIMARY KEY,document_id TEXT REFERENCES documents(id) ON DELETE CASCADE,page INTEGER,text TEXT);INSERT INTO documents VALUES('a','Physics.txt','ready',1);INSERT INTO chunks VALUES(1,'a',2,'Newton studied gravity and lunar orbits.');").unwrap();
        initialize(&db).unwrap();
        assert_eq!(lookup(&db, "gravit").unwrap()[0].page, 2);
        assert_eq!(lookup(&db, "Newton lunar").unwrap().len(), 1);
        assert!(lookup(&db, "\" OR 1=1 --").unwrap().is_empty());
        db.execute("UPDATE chunks SET text='日本語の検索文書' WHERE id=1", [])
            .unwrap();
        assert!(lookup(&db, "gravity").unwrap().is_empty());
        assert_eq!(lookup(&db, "検索").unwrap().len(), 1);
        db.execute("DELETE FROM documents WHERE id='a'", [])
            .unwrap();
        assert!(lookup(&db, "検索").unwrap().is_empty());
        initialize(&db).unwrap();
    }
}
