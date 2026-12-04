-- =====================================================================
-- Plataforma de Capacitación · Esquema PostgreSQL (>= 14)
-- Normalizado a 3FN. Claves sustitutas, integridad referencial,
-- restricciones CHECK y un usuario de aplicación con privilegios mínimos.
-- Idempotente: puede ejecutarse varias veces sin error.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS citext;

-- ---------------------------------------------------------------------
-- Catálogos
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS roles (
  id          SMALLINT PRIMARY KEY,
  code        VARCHAR(20)  NOT NULL UNIQUE CHECK (code ~ '^[A-Z_]+$'),
  name        VARCHAR(60)  NOT NULL
);

CREATE TABLE IF NOT EXISTS agencies (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        VARCHAR(80)  NOT NULL UNIQUE,
  is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Usuarios y sesiones
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id                     INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username               CITEXT       NOT NULL UNIQUE
                         CHECK (username ~ '^[a-zA-Z0-9._-]{3,40}$'),
  full_name              VARCHAR(120) NOT NULL CHECK (length(trim(full_name)) >= 3),
  email                  CITEXT       UNIQUE,
  role_id                SMALLINT     NOT NULL REFERENCES roles(id),
  agency_id              INTEGER      REFERENCES agencies(id) ON DELETE SET NULL,
  password_hash          VARCHAR(255) NOT NULL,           -- Argon2id (PHC string)
  must_change_password   BOOLEAN      NOT NULL DEFAULT TRUE,
  is_active              BOOLEAN      NOT NULL DEFAULT TRUE,
  failed_login_attempts  SMALLINT     NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0),
  locked_until           TIMESTAMPTZ,
  token_version          INTEGER      NOT NULL DEFAULT 0, -- invalida JWT emitidos
  password_changed_at    TIMESTAMPTZ,
  last_login_at          TIMESTAMPTZ,
  created_at             TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_users_agency ON users(agency_id);
CREATE INDEX IF NOT EXISTS ix_users_role   ON users(role_id);

-- Tokens de refresco: solo se guarda el hash SHA-256; rotación con detección de reuso.
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id    UUID        NOT NULL,
  token_hash   CHAR(64)    NOT NULL UNIQUE,
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_refresh_user   ON refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS ix_refresh_family ON refresh_tokens(family_id);

-- ---------------------------------------------------------------------
-- Contenido del curso
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS courses (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug             VARCHAR(80)  NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  title            VARCHAR(150) NOT NULL,
  headline         VARCHAR(150),
  subtitle         VARCHAR(200),
  kicker           VARCHAR(150),
  organization     VARCHAR(150),
  pass_percentage  SMALLINT     NOT NULL DEFAULT 80 CHECK (pass_percentage BETWEEN 1 AND 100),
  max_attempts     SMALLINT     NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 10),
  is_published     BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS course_sections (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  course_id     INTEGER      NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  position      SMALLINT     NOT NULL CHECK (position >= 0),
  title         VARCHAR(120) NOT NULL,
  content_html  TEXT         NOT NULL,          -- siempre saneado en el servidor
  updated_by    INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT uq_section_position UNIQUE (course_id, position) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE IF NOT EXISTS quiz_games (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  course_id    INTEGER      NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  position     SMALLINT     NOT NULL CHECK (position >= 0),
  title        VARCHAR(120) NOT NULL,
  subtitle     VARCHAR(150),
  description  VARCHAR(500),
  layout_row   BOOLEAN      NOT NULL DEFAULT FALSE,  -- opciones en fila
  quote        BOOLEAN      NOT NULL DEFAULT FALSE,  -- enunciado entre comillas
  CONSTRAINT uq_game_position UNIQUE (course_id, position)
);

CREATE TABLE IF NOT EXISTS quiz_questions (
  id                 INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  game_id            INTEGER      NOT NULL REFERENCES quiz_games(id) ON DELETE CASCADE,
  position           SMALLINT     NOT NULL CHECK (position >= 0),
  prompt             VARCHAR(500) NOT NULL,
  explanation        VARCHAR(800) NOT NULL,
  review_section_id  INTEGER      REFERENCES course_sections(id) ON DELETE SET NULL,
  is_active          BOOLEAN      NOT NULL DEFAULT TRUE, -- baja lógica: preserva histórico
  updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_questions_game ON quiz_questions(game_id, position);

CREATE TABLE IF NOT EXISTS quiz_options (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  question_id  INTEGER      NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
  position     SMALLINT     NOT NULL CHECK (position >= 0),
  text         VARCHAR(300) NOT NULL,
  is_correct   BOOLEAN      NOT NULL DEFAULT FALSE,
  CONSTRAINT uq_option_position UNIQUE (question_id, position)
);
-- Exactamente una opción correcta por pregunta (como máximo, a nivel de índice;
-- el servicio valida que exista una).
CREATE UNIQUE INDEX IF NOT EXISTS uq_one_correct_option
  ON quiz_options(question_id) WHERE is_correct;

-- ---------------------------------------------------------------------
-- Avance y evaluación
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS section_views (
  user_id          INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  section_id       INTEGER     NOT NULL REFERENCES course_sections(id) ON DELETE CASCADE,
  first_viewed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, section_id)
);

CREATE TABLE IF NOT EXISTS quiz_attempts (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id    INTEGER     NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  status       VARCHAR(12) NOT NULL DEFAULT 'IN_PROGRESS'
               CHECK (status IN ('IN_PROGRESS', 'FINISHED', 'VOIDED')),
  started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at  TIMESTAMPTZ,
  score        SMALLINT    CHECK (score >= 0),
  total        SMALLINT    CHECK (total > 0),
  passed       BOOLEAN,
  CHECK ((status = 'FINISHED') = (finished_at IS NOT NULL))
);
-- Varios intentos por persona (hasta courses.max_attempts), pero:
--  · como máximo uno en curso a la vez,
--  · como máximo uno aprobado (al aprobar ya no se rinde más).
-- Los intentos anulados por un administrador (VOIDED) quedan en el historial y no cuentan.
DROP INDEX IF EXISTS uq_attempt_current;   -- índice de la versión anterior (un solo intento)
CREATE UNIQUE INDEX IF NOT EXISTS uq_attempt_in_progress
  ON quiz_attempts(user_id, course_id) WHERE status = 'IN_PROGRESS';
CREATE UNIQUE INDEX IF NOT EXISTS uq_attempt_passed
  ON quiz_attempts(user_id, course_id) WHERE status = 'FINISHED' AND passed;
CREATE INDEX IF NOT EXISTS ix_attempts_user ON quiz_attempts(user_id, course_id, started_at DESC);

CREATE TABLE IF NOT EXISTS attempt_answers (
  attempt_id   INTEGER     NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
  question_id  INTEGER     NOT NULL REFERENCES quiz_questions(id),
  option_id    INTEGER     NOT NULL REFERENCES quiz_options(id),
  is_correct   BOOLEAN     NOT NULL,          -- congelado al responder (histórico fiel)
  answered_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (attempt_id, question_id)       -- una respuesta, inmutable
);

CREATE TABLE IF NOT EXISTS certificates (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  attempt_id  INTEGER     NOT NULL UNIQUE REFERENCES quiz_attempts(id) ON DELETE CASCADE,
  code        CHAR(12)    NOT NULL UNIQUE,   -- código público de verificación
  issued_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Auditoría (solo inserción)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_log (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_user_id  INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  action         VARCHAR(60)  NOT NULL,
  entity         VARCHAR(40),
  entity_id      VARCHAR(40),
  details        JSONB,
  ip             VARCHAR(45),
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_audit_created ON audit_log(created_at DESC);

-- ---------------------------------------------------------------------
-- Migraciones para bases creadas con versiones anteriores
-- ---------------------------------------------------------------------
ALTER TABLE courses ADD COLUMN IF NOT EXISTS max_attempts SMALLINT NOT NULL DEFAULT 3
  CHECK (max_attempts BETWEEN 1 AND 10);

-- ---------------------------------------------------------------------
-- Datos de catálogo obligatorios
-- ---------------------------------------------------------------------
INSERT INTO roles (id, code, name) VALUES
  (1, 'ADMIN', 'Administrador'),
  (2, 'COLABORADOR', 'Colaborador')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------
-- Vista de reporte (lectura) para estadísticas por persona
-- ---------------------------------------------------------------------
-- Se recrea siempre: así las bases existentes reciben la definición nueva.
DROP VIEW IF EXISTS v_user_progress;
CREATE VIEW v_user_progress AS
SELECT u.id                AS user_id,
       c.id                AS course_id,
       (SELECT count(*) FROM course_sections s WHERE s.course_id = c.id) AS sections_total,
       (SELECT count(*) FROM section_views v
          JOIN course_sections s ON s.id = v.section_id
         WHERE v.user_id = u.id AND s.course_id = c.id)                  AS sections_viewed,
       (SELECT count(*) FROM quiz_attempts x
         WHERE x.user_id = u.id AND x.course_id = c.id AND x.status <> 'VOIDED') AS attempts_used,
       c.max_attempts,
       a.id                AS attempt_id,             -- último intento vigente
       a.status            AS attempt_status,
       a.score, a.total, a.passed, a.started_at, a.finished_at,
       ce.code             AS certificate_code,
       ce.issued_at        AS certificate_issued_at
  FROM users u
 CROSS JOIN courses c
  LEFT JOIN LATERAL (
        SELECT * FROM quiz_attempts x
         WHERE x.user_id = u.id AND x.course_id = c.id AND x.status <> 'VOIDED'
         ORDER BY x.started_at DESC, x.id DESC LIMIT 1) a ON TRUE
  LEFT JOIN certificates ce ON ce.attempt_id = a.id;
