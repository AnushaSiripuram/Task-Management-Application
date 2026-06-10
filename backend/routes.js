const express = require("express");
const router = express.Router();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("./db");
require("dotenv").config();

const JWT_SECRET = process.env.JWT_SECRET || "your_jwt_secret_key";

// ─── Middleware ─────────────────────────────────────────────────────────────

const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Unauthorized: No token provided" });
  }
  const token = authHeader.split(" ")[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch {
    return res.status(401).json({ message: "Unauthorized: Invalid token" });
  }
};

// ─── Auth Routes ─────────────────────────────────────────────────────────────

// POST /api/auth/register
router.post("/auth/register", async (req, res) => {
  const { username, email, password } = req.body;
  if (!username || !email || !password) {
    return res.status(400).json({ message: "All fields are required" });
  }
  try {
    const [existing] = await db.query(
      "SELECT id FROM users WHERE email = ? OR username = ?",
      [email, username]
    );
    if (existing.length > 0) {
      return res.status(409).json({ message: "Username or email already exists" });
    }
    const hashedPassword = await bcrypt.hash(password, 12);
    const [result] = await db.query(
      "INSERT INTO users (username, email, password) VALUES (?, ?, ?)",
      [username, email, hashedPassword]
    );
    res.status(201).json({ message: "Account created successfully", userId: result.insertId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// POST /api/auth/login
router.post("/auth/login", async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ message: "Email and password are required" });
  }
  try {
    const [users] = await db.query("SELECT * FROM users WHERE email = ?", [email]);
    if (users.length === 0) {
      return res.status(401).json({ message: "Invalid email or password" });
    }
    const user = users[0];
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid email or password" });
    }
    const token = jwt.sign(
      { id: user.id, username: user.username, email: user.email },
      JWT_SECRET,
      { expiresIn: "7d" }
    );
    res.json({
      message: "Login successful",
      token,
      user: { id: user.id, username: user.username, email: user.email },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// ─── Task Routes ─────────────────────────────────────────────────────────────

// GET /api/tasks — get all tasks for logged-in user
router.get("/tasks", authenticate, async (req, res) => {
  try {
    const { status, priority, search } = req.query;
    let query = "SELECT * FROM tasks WHERE user_id = ?";
    const params = [req.user.id];

    if (status) { query += " AND status = ?"; params.push(status); }
    if (priority) { query += " AND priority = ?"; params.push(priority); }
    if (search) { query += " AND title LIKE ?"; params.push(`%${search}%`); }

    query += " ORDER BY created_at DESC";
    const [tasks] = await db.query(query, params);
    res.json(tasks);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// POST /api/tasks — create a new task
router.post("/tasks", authenticate, async (req, res) => {
  const { title, description, status, priority, due_date } = req.body;
  if (!title) {
    return res.status(400).json({ message: "Title is required" });
  }
  try {
    const [result] = await db.query(
      "INSERT INTO tasks (user_id, title, description, status, priority, due_date) VALUES (?, ?, ?, ?, ?, ?)",
      [req.user.id, title, description || null, status || "pending", priority || "medium", due_date || null]
    );
    const [newTask] = await db.query("SELECT * FROM tasks WHERE id = ?", [result.insertId]);
    res.status(201).json(newTask[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// PUT /api/tasks/:id — update a task
router.put("/tasks/:id", authenticate, async (req, res) => {
  const { title, description, status, priority, due_date } = req.body;
  try {
    const [tasks] = await db.query(
      "SELECT * FROM tasks WHERE id = ? AND user_id = ?",
      [req.params.id, req.user.id]
    );
    if (tasks.length === 0) {
      return res.status(404).json({ message: "Task not found" });
    }
    await db.query(
      "UPDATE tasks SET title = ?, description = ?, status = ?, priority = ?, due_date = ? WHERE id = ? AND user_id = ?",
      [
        title || tasks[0].title,
        description !== undefined ? description : tasks[0].description,
        status || tasks[0].status,
        priority || tasks[0].priority,
        due_date !== undefined ? due_date : tasks[0].due_date,
        req.params.id,
        req.user.id,
      ]
    );
    const [updated] = await db.query("SELECT * FROM tasks WHERE id = ?", [req.params.id]);
    res.json(updated[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// DELETE /api/tasks/:id — delete a task
router.delete("/tasks/:id", authenticate, async (req, res) => {
  try {
    const [result] = await db.query(
      "DELETE FROM tasks WHERE id = ? AND user_id = ?",
      [req.params.id, req.user.id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Task not found" });
    }
    res.json({ message: "Task deleted successfully" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// GET /api/tasks/stats — task counts by status
router.get("/tasks/stats", authenticate, async (req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT status, COUNT(*) as count FROM tasks WHERE user_id = ? GROUP BY status",
      [req.user.id]
    );
    const stats = { pending: 0, "in-progress": 0, completed: 0 };
    rows.forEach((r) => (stats[r.status] = r.count));
    res.json(stats);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

module.exports = router;
