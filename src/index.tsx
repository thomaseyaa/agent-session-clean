import { render } from "ink";
import { App } from "./ui.js";

const { waitUntilExit } = render(<App onExit={() => {}} />);
await waitUntilExit();
