import { Server } from "socket.io";
import UserModel from "./Models/user.model.js";
import MessageModel from "./Models/message.model.js";
import ConversationModel from "./Models/conversation.model.js";

export let io;

const onlineCount = {}; // userId -> number of connected devices
const activeCalls = {};
const callTimeouts = {};

// Room name for a user. Works with io.to(...)
export const getReceiverSocketId = (receiverId) => String(receiverId);

export const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: "http://localhost:5173",
      methods: ["GET", "POST"],
      credentials: true,
    },
  });

  io.on("connection", (socket) => {
    const userId = socket.handshake.query.userId;
    const validUser = userId && userId !== "undefined";

    if (validUser) {
      socket.join(userId); // every device joins the same room
      onlineCount[userId] = (onlineCount[userId] || 0) + 1;
    }

    io.emit("getOnlineUsers", Object.keys(onlineCount));

    socket.on("disconnect", async () => {
      if (!validUser) return;

      onlineCount[userId] = (onlineCount[userId] || 1) - 1;

      // Only act when the LAST device disconnects
      if (onlineCount[userId] <= 0) {
        delete onlineCount[userId];

        try {
          const user = await UserModel.findById(userId);
          if (user) {
            const time = new Date().toLocaleTimeString("en-US", {
              timeZone: "Asia/Karachi",
              hour: "2-digit",
              minute: "2-digit",
              hour12: true,
            });
            user.userarr.push(time);
            await user.save();
            io.emit("gettime", time);
          }
        } catch (err) {
          console.error("disconnect error:", err);
        }

        // Clean up call state
        const other = activeCalls[userId];
        if (other) {
          io.to(other).emit("call:end", { from: userId });
          delete activeCalls[other];
          delete activeCalls[userId];
        }
        if (callTimeouts[userId]) {
          clearTimeout(callTimeouts[userId]);
          delete callTimeouts[userId];
        }
      }

      io.emit("getOnlineUsers", Object.keys(onlineCount));
    });

    socket.on("handelseen", async (props) => {
      try {
        await MessageModel.updateMany(
          { conversationId: props.conversationId, seen: false },
          { $set: { seen: true } },
        );

        const conversation = await ConversationModel.findById(
          props.conversationId,
        );
        if (!conversation) return;

        const messagearray = await MessageModel.find({
          _id: { $in: conversation.messages },
        });

        io.to(String(props.receiverId)).emit("message-read", messagearray);
        // keep the reader's other devices in sync too
        io.to(userId).emit("message-read", messagearray);
      } catch (err) {
        console.error("handelseen error:", err);
      }
    });

    // ================= CALL SIGNALING =================

    socket.on("call:offer", ({ to, offer, isVideo }) => {
      if (!to || !offer) return;

      if (activeCalls[to]) {
        socket.emit("call:failed", { reason: "User is busy" });
        return;
      }

      if (!onlineCount[to]) {
        socket.emit("call:failed", { reason: "User is offline" });
        return;
      }

      activeCalls[userId] = to;
      activeCalls[to] = userId;

      // rings on ALL devices of the receiver
      io.to(to).emit("call:offer", { from: userId, offer, isVideo: !!isVideo });

      callTimeouts[userId] = setTimeout(() => {
        if (activeCalls[userId] === to) {
          delete activeCalls[userId];
          delete activeCalls[to];
          delete callTimeouts[userId];
          socket.emit("call:failed", { reason: "No answer" });
          io.to(to).emit("call:end", { from: userId });
        }
      }, 60000);
    });

    socket.on("call:answer", ({ to, answer }) => {
      if (callTimeouts[to]) {
        clearTimeout(callTimeouts[to]);
        delete callTimeouts[to];
      }
      io.to(to).emit("call:answer", { from: userId, answer });

      // stop ringing on the receiver's other devices
      socket.to(userId).emit("call:answered-elsewhere", { from: to });
    });

    socket.on("call:ice-candidate", ({ to, candidate }) => {
      io.to(to).emit("call:ice-candidate", { from: userId, candidate });
    });

    socket.on("call:reject", ({ to }) => {
      if (callTimeouts[userId]) {
        clearTimeout(callTimeouts[userId]);
        delete callTimeouts[userId];
      }
      io.to(to).emit("call:rejected", { from: userId });
      delete activeCalls[userId];
      delete activeCalls[to];
    });

    socket.on("call:end", ({ to }) => {
      if (callTimeouts[userId]) {
        clearTimeout(callTimeouts[userId]);
        delete callTimeouts[userId];
      }
      io.to(to).emit("call:end", { from: userId });
      delete activeCalls[userId];
      delete activeCalls[to];
    });
  });

  return io;
};
