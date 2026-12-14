import { mount } from "svelte";
import App from "./app/App.svelte";
import { win } from "./bridge/native";
import "./themes/paper.css";
const target = document.getElementById("app")!;
if (win.label.startsWith("diagram-"))
  import("./reader/diagrams/detached").then((m) => m.detached(target));
else mount(App, { target });
