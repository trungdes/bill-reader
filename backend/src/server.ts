import { app } from "./app.ts";

const port = Number(process.env.PORT ?? 3000);

app.listen(port, (error) => {
  if (error) {
    throw error;
  }
  console.log(`Backend listening on http://localhost:${port}`);
});
