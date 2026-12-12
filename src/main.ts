import { mount } from "svelte";
import App from "./app/App.svelte";
import "./themes/paper.css";
mount(App, { target: document.getElementById("app")! });
