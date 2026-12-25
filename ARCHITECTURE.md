# Architecture

```
shared/   the game itself: city, driving, traffic, simulation, content. No browser or Node code.
client/   Three.js renderer, audio, controls, interface. Talks to a Session.
server/   Node, WebSocket rooms, SQLite. Runs the same simulation as authority.
tests/    Vitest suites and browser gameplay tests.
```

**One simulation, two homes.** `shared/sim.ts` runs in the browser for offline play and on the server for multiplayer, so the rules cannot drift apart. Its state `s` is plain JSON; saving is serializing it.

**Trust.** Clients send steering input and named commands, never results. `Sim.post()` is the only place cash changes and `Sim.complete()` the only place a job pays; both are covered by tests. Input is spent from a real-time budget, so flooding does not make a truck faster.

**Network.** The server steps at 60 Hz, sends nearby positions 15 times a second, and sends business data only when a section changes. The client predicts its own truck with the same `stepBody` function, replays unacknowledged input after each update, and interpolates everyone else. Recovery steps advance with the input stream, so lag never costs a timing bonus. A saved token returns you to your company after a drop. Rooms save every 30 seconds, when emptied, and on shutdown.

**City.** `shared/city.ts` generates the same map everywhere from a fixed seed: a bent grid, two elevated freeways with an interchange and diamond ramps, a canyon road, 12 districts, about 1,100 buildings and 66 named lots. Routing is a shortest-time search over directed edges with no U-turns. `ground()` is level-aware, so a freeway and the street beneath it coexist.

**Traffic.** Cars and employee trucks are lane-following agents with car-following, signals, gap-checked left turns and overtaking. Ambient cars exist only around players and are pooled.

**Rendering.** City geometry is merged into 250 m chunks sharing one material with a texture array, about 70 to 110 draw calls in total. Cars, people, cones and lights are instanced. Street lighting is one baked light map. Wet roads come from the shader plus stretched light reflections. Small props drop out with distance and resolution adapts to frame time.

**Adding content.** Trucks, jobs, contracts, customers and events are tables in `shared/data.ts`.
