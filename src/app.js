import express from "express";
import cors from "cors";
import AuthRouter from "./Router/auth.routes.js";
import cookieParser from "cookie-parser";
import ChatRouter from "./Router/chat.routes.js";
import ConnectDB from "./config/Database.js";
import { createServer } from "http";
import { initSocket } from "./socket.js";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let app = express();

app.use(
  cors({
    origin: "http://localhost:5173",
    credentials: true,
  }),
);

app.use(express.json());
app.use(cookieParser());

await ConnectDB();

// 1. API routes FIRST
app.get("/api/hello", (req, res) => {
  res.json({ message: "Hello from API" });
});
app.use(AuthRouter);
app.use(ChatRouter);

// 2. Serve the React build (dist is in backend/, one level above src/)
const distPath = path.join(__dirname, "../dist");
app.use(express.static(distPath));

// 3. Catch-all LAST (Express 5 syntax)
app.get("/{*splat}", (req, res) => {
  res.sendFile(path.join(distPath, "index.html"));
});

const httpServer = createServer(app);

initSocket(httpServer);

export default httpServer;
