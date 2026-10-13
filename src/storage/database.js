/**
 * SQLite Database Manager
 * Wraps node:sqlite DatabaseSync with transactions, schema initialization, and foreign keys
 */

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PersistenceError } from '../core/errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class DatabaseManager {
  constructor(options = {}) {
    this.inMemory = Boolean(options.inMemory);
    this.dbPath = this.inMemory ? ':memory:' : (options.dbPath || 'data/article_automation.db');
    this.db = null;
  }

  init() {
    try {
      if (!this.inMemory) {
        const dir = path.dirname(this.dbPath);
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
      }

      this.db = new DatabaseSync(this.dbPath);

      // Enforce foreign key constraints
      this.db.exec('PRAGMA foreign_keys = ON;');

      // If persistent, set WAL mode for concurrency and durability
      if (!this.inMemory) {
        this.db.exec('PRAGMA journal_mode = WAL;');
        this.db.exec('PRAGMA synchronous = NORMAL;');
      }

      // Apply schema
      const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
      this.db.exec(schemaSql);

      return this;
    } catch (error) {
      throw new PersistenceError(`Failed to initialize SQLite database: ${error.message}`, { dbPath: this.dbPath });
    }
  }

  transaction(callback) {
    if (!this.db) {
      throw new PersistenceError('Database is not initialized');
    }

    try {
      this.db.exec('BEGIN IMMEDIATE TRANSACTION;');
      const result = callback(this.db);
      this.db.exec('COMMIT;');
      return result;
    } catch (error) {
      try {
        this.db.exec('ROLLBACK;');
      } catch (rbError) {
        // Ignored or logged if rollback fails
      }
      throw error;
    }
  }

  exec(sql) {
    return this.db.exec(sql);
  }

  prepare(sql) {
    return this.db.prepare(sql);
  }

  close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  backup(destinationPath) {
    if (this.inMemory) {
      throw new PersistenceError('Cannot backup in-memory database to file via file copy');
    }
    const destDir = path.dirname(destinationPath);
    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true });
    }
    fs.copyFileSync(this.dbPath, destinationPath);
    return true;
  }
}

export function createDatabase(options = {}) {
  const manager = new DatabaseManager(options);
  manager.init();
  return manager;
}
