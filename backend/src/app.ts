import express from "express";

const app = express();

app.get("/health", (req, res) => {
    res.json({ status: "ok"});
})
const port: number = Number(process.env.PORT ?? 3000);

app.listen(port, (error) => {
    if(error) {
        throw error;
    }
    console.log(`Backend listening on http://localhost:${port}`);
});