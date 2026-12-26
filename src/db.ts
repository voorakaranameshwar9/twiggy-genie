import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { useStore } from "./guardrails.ts";

export const db = new DatabaseSync(process.env.DB_PATH ?? "genie.db");
db.exec(`PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE,pass TEXT,diet TEXT NOT NULL,allergens TEXT NOT NULL,city TEXT NOT NULL,address TEXT,lat REAL,lng REAL,budget INTEGER);
CREATE TABLE IF NOT EXISTS tokens(hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER);
CREATE TABLE IF NOT EXISTS restaurants(id TEXT PRIMARY KEY,name TEXT,city TEXT,cuisine TEXT,description TEXT,lat REAL,lng REAL,rating REAL,is_open INTEGER);
CREATE TABLE IF NOT EXISTS dishes(id TEXT PRIMARY KEY,restaurant_id TEXT REFERENCES restaurants(id),name TEXT,veg_type TEXT,jain INTEGER,spice INTEGER,allergens TEXT,price INTEGER,prep INTEGER,rating REAL);
CREATE TABLE IF NOT EXISTS cart(user_id TEXT REFERENCES users(id),dish_id TEXT REFERENCES dishes(id),qty INTEGER,PRIMARY KEY(user_id,dish_id));
CREATE TABLE IF NOT EXISTS confirmations(id TEXT PRIMARY KEY,data TEXT);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id),items TEXT,total INTEGER,placed_at INTEGER,cancelled INTEGER DEFAULT 0);`);

useStore({
  get: k => { const r = db.prepare("SELECT data FROM confirmations WHERE id=?").get(k) as any; return r && JSON.parse(r.data); },
  set: (k, v) => db.prepare("INSERT INTO confirmations VALUES(?,?)").run(k, JSON.stringify(v)),
  delete: k => db.prepare("DELETE FROM confirmations WHERE id=?").run(k),
});

const load = (f: string) => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), "utf8"));
const r = db.prepare("INSERT OR IGNORE INTO restaurants VALUES(?,?,?,?,?,?,?,?,?)");
for (const x of load("restaurants")) r.run(x.id, x.name, x.city, x.cuisine, x.description, x.lat, x.lng, x.rating, +x.is_open);
const d = db.prepare("INSERT OR IGNORE INTO dishes VALUES(?,?,?,?,?,?,?,?,?,?)");
for (const x of load("dishes")) d.run(x.id, x.restaurant_id, x.name, x.veg_type, +x.jain_friendly, x.spice_level, JSON.stringify(x.allergens), x.price, x.prep_minutes, x.rating);
