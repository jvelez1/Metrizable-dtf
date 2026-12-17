//! Minimal binding for the system SQLite library, native binary only.
//! One connection per request under the same lock as editor and MCP writes.
//! SQL is static. All application data is bound, including labels and IDs.
use std::ffi::{c_char, c_int, c_void, CString};
use std::io::{Error, Result};
use std::path::Path;
use std::ptr::null_mut;

#[link(name = "sqlite3")]
extern "C" {
    fn sqlite3_open(name: *const c_char, out: *mut *mut c_void) -> c_int;
    fn sqlite3_close(db: *mut c_void) -> c_int;
    fn sqlite3_exec(
        db: *mut c_void,
        sql: *const c_char,
        cb: Option<
            unsafe extern "C" fn(*mut c_void, c_int, *mut *mut c_char, *mut *mut c_char) -> c_int,
        >,
        arg: *mut c_void,
        msg: *mut *mut c_char,
    ) -> c_int;
    fn sqlite3_prepare_v2(
        db: *mut c_void,
        sql: *const c_char,
        n: c_int,
        out: *mut *mut c_void,
        tail: *mut *const c_char,
    ) -> c_int;
    fn sqlite3_bind_blob(
        stmt: *mut c_void,
        index: c_int,
        data: *const c_void,
        len: c_int,
        free: Option<unsafe extern "C" fn(*mut c_void)>,
    ) -> c_int;
    fn sqlite3_step(stmt: *mut c_void) -> c_int;
    fn sqlite3_column_blob(stmt: *mut c_void, col: c_int) -> *const u8;
    fn sqlite3_column_bytes(stmt: *mut c_void, col: c_int) -> c_int;
    fn sqlite3_finalize(stmt: *mut c_void) -> c_int;
}

pub struct Db(*mut c_void);
struct Query(*mut c_void);
fn failure() -> Error {
    Error::other("Local catalog unavailable")
}
fn check(rc: c_int) -> Result<()> {
    if rc == 0 {
        Ok(())
    } else {
        Err(failure())
    }
}
impl Drop for Db {
    fn drop(&mut self) {
        // All statements are local to query() and finalized before close. Closing
        // also rolls back a transaction if any operation returned early.
        unsafe {
            sqlite3_close(self.0);
        }
    }
}
impl Drop for Query {
    fn drop(&mut self) {
        unsafe {
            sqlite3_finalize(self.0);
        }
    }
}
impl Db {
    pub fn open(path: &Path) -> Result<Self> {
        let path = CString::new(path.as_os_str().as_encoded_bytes())?;
        let mut db = null_mut();
        let rc = unsafe { sqlite3_open(path.as_ptr(), &mut db) };
        let conn = Self(db);
        check(rc)?;
        Ok(conn)
    }
    pub fn exec(&self, sql: &'static str) -> Result<()> {
        let sql = CString::new(sql)?;
        unsafe {
            check(sqlite3_exec(
                self.0,
                sql.as_ptr(),
                None,
                null_mut(),
                null_mut(),
            ))
        }
    }
    // A write or a single scalar result. Copy before stepping or finalizing.
    pub fn query(&self, sql: &'static str, params: &[&[u8]]) -> Result<Option<Vec<u8>>> {
        let sql = CString::new(sql)?;
        let mut stmt = null_mut();
        unsafe {
            check(sqlite3_prepare_v2(
                self.0,
                sql.as_ptr(),
                -1,
                &mut stmt,
                null_mut(),
            ))?;
            let stmt = Query(stmt);
            for (i, p) in params.iter().enumerate() {
                // SQLITE_STATIC: the slices are borrowed for this call and outlive stmt.
                check(sqlite3_bind_blob(
                    stmt.0,
                    i as i32 + 1,
                    p.as_ptr().cast(),
                    p.len().try_into().map_err(|_| failure())?,
                    None,
                ))?;
            }
            match sqlite3_step(stmt.0) {
                101 => Ok(None), // DONE
                100 => {
                    // ROW
                    let ptr = sqlite3_column_blob(stmt.0, 0);
                    let n = sqlite3_column_bytes(stmt.0, 0);
                    let bytes = if n == 0 {
                        vec![]
                    } else if ptr.is_null() || n < 0 {
                        return Err(failure());
                    } else {
                        std::slice::from_raw_parts(ptr, n as usize).to_vec()
                    };
                    if sqlite3_step(stmt.0) != 101 {
                        return Err(failure());
                    }
                    Ok(Some(bytes))
                }
                _ => Err(failure()),
            }
        }
    }
}
