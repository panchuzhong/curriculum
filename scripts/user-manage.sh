#!/bin/bash
# Teacher user management script
# Usage: bash scripts/user-manage.sh <command> [args...]

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
DB="${DB_PATH:-$PROJECT_ROOT/data/data.db}"
CMD="${1:-}"

# ── Help ──────────────────────────────────────────────────────────
if [ -z "$CMD" ] || [ "$CMD" = "help" ] || [ "$CMD" = "-h" ] || [ "$CMD" = "--help" ]; then
  cat <<EOF
Usage: bash scripts/user-manage.sh <command> [args...]

Commands:
  list                        List all teachers (id, username, name, created)
  info      [teacher-id]      Show detailed info for a teacher (default: 1)
  register  <username> <name> <password>
                              Register a new teacher (generates API key,
                              seeds default pricing tiers)
  reset-pw  <new-password> [teacher-id]
                              Reset password (default teacher-id: 1)
  delete    <teacher-id>      Delete a teacher and ALL their data
                              Prompts for confirmation before proceeding

Environment:
  DB_PATH   Path to SQLite database (default: ./data/data.db)

Examples:
  bash scripts/user-manage.sh list
  bash scripts/user-manage.sh info
  bash scripts/user-manage.sh info 2
  bash scripts/user-manage.sh register teacher01 "张老师" mypassword
  bash scripts/user-manage.sh reset-pw mynewpassword
  bash scripts/user-manage.sh delete 3
EOF
  exit 0
fi

# ── Check DB exists ───────────────────────────────────────────────
if [ ! -f "$DB" ]; then
  echo "Error: Database not found at $DB"
  echo "Set DB_PATH to the correct path."
  exit 1
fi

validate_tid() {
  if [[ ! "$1" =~ ^[0-9]+$ ]] || [ "$1" -lt 1 ]; then
    echo "Error: teacher-id must be a positive integer, got: $1"
    exit 1
  fi
}

sql() {
  sqlite3 -cmd ".timeout 5000" "$@"
}

hash_password() {
  printf '%s' "$1" | (cd "$PROJECT_ROOT" && node -e 'const fs=require("fs"),bcrypt=require("bcryptjs"),p=fs.readFileSync(0,"utf8");if(bcrypt.truncates(p)){console.error("Error: password must be at most 72 UTF-8 bytes.");process.exit(1)}bcrypt.hash(p,12).then(h=>console.log(h))')
}

# ── list ──────────────────────────────────────────────────────────
if [ "$CMD" = "list" ]; then
  echo "ID  Username        Name                 Created"
  echo "--- --------------- -------------------- -------------------"
  sql -separator "  " "$DB" \
    "SELECT printf('%-3s', id), printf('%-15s', username), printf('%-20s', name), created_at FROM teachers ORDER BY id;"
  exit 0
fi

# ── info ──────────────────────────────────────────────────────────
if [ "$CMD" = "info" ]; then
  TID="${2:-1}"
  validate_tid "$TID"
  USER_JSON=$(sql -json "$DB" "SELECT id, username, name, COALESCE(api_key_hint, CASE WHEN api_key IS NOT NULL THEN substr(api_key,1,4) || '...' || substr(api_key,-4) END) AS api_key, subjects, created_at FROM teachers WHERE id = $TID;")
  if [ -z "$USER_JSON" ]; then
    echo "Error: Teacher id=$TID not found."
    exit 1
  fi
  CLASS_COUNT=$(sql "$DB" "SELECT COUNT(*) FROM classes WHERE teacher_id = $TID AND deleted = 0;")
  ALL_CLASS_COUNT=$(sql "$DB" "SELECT COUNT(*) FROM classes WHERE teacher_id = $TID;")
  STUDENT_COUNT=$(sql "$DB" "SELECT COUNT(*) FROM students WHERE teacher_id = $TID;")
  SCHED_COUNT=$(sql "$DB" "SELECT COUNT(*) FROM schedules WHERE class_id IN (SELECT id FROM classes WHERE teacher_id = $TID);")

  printf '%s' "$USER_JSON" | node -e '
    const [u] = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const v = (x) => (x == null ? "" : String(x));
    console.log(`ID        : ${v(u.id)}`);
    console.log(`Username  : ${v(u.username)}`);
    console.log(`Name      : ${v(u.name)}`);
    console.log(`API Key   : ${v(u.api_key)}`);
    console.log(`Subjects  : ${v(u.subjects)}`);
    console.log(`Created   : ${v(u.created_at)}`);
  '
  cat <<EOF

Classes   : $CLASS_COUNT active ($ALL_CLASS_COUNT total including deleted)
Students  : $STUDENT_COUNT
Schedules : $SCHED_COUNT
EOF
  exit 0
fi

# ── register ────────────────────────────────────────────────────────
if [ "$CMD" = "register" ]; then
  USERNAME="${2:-}"
  NAME="${3:-}"
  PASS="${4:-}"

  if [ -z "$USERNAME" ] || [ -z "$NAME" ] || [ -z "$PASS" ]; then
    echo "Usage: bash scripts/user-manage.sh register <username> <name> <password>"
    exit 1
  fi
  if [[ ! "$USERNAME" =~ ^[A-Za-z0-9]{3,20}$ ]]; then
    echo "Error: username must be 3-20 ASCII letters or digits."
    exit 1
  fi
  if [ "${#NAME}" -gt 100 ]; then
    echo "Error: name must be at most 100 characters."
    exit 1
  fi
  if [ "${#PASS}" -lt 8 ] || [ "${#PASS}" -gt 128 ]; then
    echo "Error: password must be at least 8 characters and at most 72 UTF-8 bytes."
    exit 1
  fi

  # Escape single quotes for SQL safety
  SQL_USER="${USERNAME//\'/\'\'}"
  SQL_NAME="${NAME//\'/\'\'}"

  EXISTS=$(sql "$DB" "SELECT COUNT(*) FROM teachers WHERE username = '${SQL_USER}';")
  if [ "$EXISTS" -gt 0 ]; then
    echo "Error: Username '$USERNAME' already taken."
    exit 1
  fi

  HASH=$(hash_password "$PASS")
  API_KEY=$(node -e "console.log(require('node:crypto').randomUUID())")
  API_KEY_HASH=$(printf '%s' "$API_KEY" | node --input-type=module -e 'import { createHash } from "node:crypto"; import { readFileSync } from "node:fs"; console.log(createHash("sha256").update(readFileSync(0)).digest("hex"));')
  API_KEY_HINT="${API_KEY:0:4}...${API_KEY: -4}"
  SUBJECTS='["数学","物理","化学","英语","语文","生物","历史","地理","政治"]'

  # Registration and tier seeding must share one SQLite connection and one
  # transaction. last_insert_rowid() is connection-local, so querying it from
  # a later sqlite3 process would incorrectly return 0.
  TID=$(sql -bail "$DB" <<SQL
PRAGMA foreign_keys = ON;
BEGIN IMMEDIATE;
INSERT INTO teachers (username, password_hash, name, api_key_hash, api_key_hint, subjects)
  VALUES ('${SQL_USER}', '$HASH', '${SQL_NAME}', '$API_KEY_HASH', '$API_KEY_HINT', '$SUBJECTS')
  RETURNING id;
INSERT INTO pricing_tiers (teacher_id, min_students, max_students, price_per_student_per_hour)
  SELECT id, 1, 1, 800 FROM teachers WHERE username = '${SQL_USER}'
  UNION ALL SELECT id, 2, 2, 600 FROM teachers WHERE username = '${SQL_USER}'
  UNION ALL SELECT id, 3, 3, 500 FROM teachers WHERE username = '${SQL_USER}'
  UNION ALL SELECT id, 4, 4, 400 FROM teachers WHERE username = '${SQL_USER}'
  UNION ALL SELECT id, 5, 999, 200 FROM teachers WHERE username = '${SQL_USER}';
COMMIT;
SQL
  )

  echo "Teacher registered successfully."
  echo ""
  echo "ID        : $TID"
  echo "Username  : $USERNAME"
  echo "Name      : $NAME"
  echo "API Key   : $API_KEY"
  exit 0
fi

# ── reset-pw ──────────────────────────────────────────────────────
if [ "$CMD" = "reset-pw" ]; then
  PASS="${2:-}"
  TID="${3:-1}"

  if [ -z "$PASS" ]; then
    echo "Usage: bash scripts/user-manage.sh reset-pw <new-password> [teacher-id]"
    exit 1
  fi
  if [ "${#PASS}" -lt 8 ] || [ "${#PASS}" -gt 128 ]; then
    echo "Error: password must be at least 8 characters and at most 72 UTF-8 bytes."
    exit 1
  fi

  validate_tid "$TID"
  EXISTS=$(sql "$DB" "SELECT COUNT(*) FROM teachers WHERE id = $TID;")
  if [ "$EXISTS" -eq 0 ]; then
    echo "Error: Teacher id=$TID not found."
    exit 1
  fi

  HASH=$(hash_password "$PASS")
  SQL_HASH="${HASH//\'/\'\'}"
  sql -bail "$DB" "UPDATE teachers SET password_hash = '${SQL_HASH}', pwd_version = COALESCE(pwd_version, 0) + 1 WHERE id = $TID;"
  echo "Password updated for teacher id=$TID."
  exit 0
fi

# ── delete ────────────────────────────────────────────────────────
if [ "$CMD" = "delete" ]; then
  TID="${2:-}"

  if [ -z "$TID" ]; then
    echo "Usage: bash scripts/user-manage.sh delete <teacher-id>"
    echo ""
    echo "This will PERMANENTLY DELETE the teacher and ALL their data:"
    echo "  classes, students, schedules, class-student links,"
    echo "  pricing tiers, semesters, holidays, audit log"
    exit 1
  fi

  validate_tid "$TID"
  USER=$(sql "$DB" "SELECT username || ' (' || name || ')' FROM teachers WHERE id = $TID;")
  if [ -z "$USER" ]; then
    echo "Error: Teacher id=$TID not found."
    exit 1
  fi

  CLASS_COUNT=$(sql "$DB" "SELECT COUNT(*) FROM classes WHERE teacher_id = $TID;")
  STUDENT_COUNT=$(sql "$DB" "SELECT COUNT(*) FROM students WHERE teacher_id = $TID;")
  SCHED_COUNT=$(sql "$DB" "SELECT COUNT(*) FROM schedules WHERE class_id IN (SELECT id FROM classes WHERE teacher_id = $TID);")

  echo "You are about to DELETE teacher: $USER"
  echo ""
  echo "  Classes     : $CLASS_COUNT"
  echo "  Students    : $STUDENT_COUNT"
  echo "  Schedules   : $SCHED_COUNT"
  echo "  (plus pricing tiers, semesters, holidays, audit log)"
  echo ""
  read -r -p "Type 'yes' to confirm: " CONFIRM
  if [ "$CONFIRM" != "yes" ]; then
    echo "Aborted."
    exit 0
  fi

  sql -bail "$DB" <<SQL
PRAGMA foreign_keys = ON;
BEGIN IMMEDIATE;
  DELETE FROM schedules    WHERE class_id IN (SELECT id FROM classes WHERE teacher_id = $TID);
  DELETE FROM class_students WHERE class_id IN (SELECT id FROM classes WHERE teacher_id = $TID)
                                OR student_id IN (SELECT id FROM students WHERE teacher_id = $TID);
  DELETE FROM class_pricing  WHERE class_id IN (SELECT id FROM classes WHERE teacher_id = $TID);
  DELETE FROM classes        WHERE teacher_id = $TID;
  DELETE FROM students       WHERE teacher_id = $TID;
  DELETE FROM pricing_tiers  WHERE teacher_id = $TID;
  DELETE FROM semesters      WHERE teacher_id = $TID;
  DELETE FROM holidays       WHERE teacher_id = $TID;
  DELETE FROM audit_log      WHERE teacher_id = $TID;
  DELETE FROM teachers      WHERE id = $TID;
COMMIT;
SQL

  echo "Done. Teacher id=$TID and all their data deleted."
  exit 0
fi

# ── Unknown command ────────────────────────────────────────────────
echo "Unknown command: $CMD"
echo "Run 'bash scripts/user-manage.sh help' for usage."
exit 1
