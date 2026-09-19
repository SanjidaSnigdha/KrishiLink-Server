const express = require("express");
const cors = require("cors");
import { MongoClient, ServerApiVersion } from "mongodb";
const app = express();
const port = process.env.PORT || 3000;

// middleware
app.use(cors());
app.use(express.json());


const uri =
  "mongodb+srv://your_user:your_password@cluster0.cdjooie.mongodb.net/?appName=Cluster0";

app.get("/", (req, res) => {
  res.send("Smart server is running");
});

app.listen(port, () => {
  console.log(`Smart server is running on port: ${port}`);
});
