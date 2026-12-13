import { verify } from "../examples/basic";
import { show, close, counts } from "./host";

if (location.search === "?example") {
  await verify();
  window.passed = true;
} else {
  Object.assign(window, { show, unmount: close, counts });
}
