# Geometric Sculpture Designer

![The same three designs twice, roses, flowers and interlaced bands: colored by direction above, as thick white sculptures below](docs/samples.png)

Design **geometric sculptures** with polyhedral symmetry in your browser. Draw one piece; it is repeated around a Platonic solid.

**<https://monman53.github.io/geometric-sculpture-designer/>**

![Geometric Sculpture Designer: the sculpture on the left, the piece being edited on the right](docs/screenshot.png)

The shapes are related to modular origami, kusudama, slide-together paper constructions and modular lampshades: many copies of one piece that meet, overlap and pass through each other.

## Features

- Tetrahedron, cube, octahedron, dodecahedron and icosahedron, with rotational or mirror symmetry
- Bezier and straight outlines: add, split, cut and join points
- Curved pieces: drag points in the 3D view to raise or lower them
- Random designs
- Auto rotate
- Several color schemes, including a lamp lit from inside
- STL export for 3D printing, with adjustable size, thickness and joints
- SVG export of flat pieces
- Share a picture, or a link that opens the design
- Export and import designs as JSON files

## Usage

| | |
| --- | --- |
| Rotate the 3D view | Drag |
| Move either view | Shift-drag |
| Zoom | Scroll |
| Change the height of a point | Drag it in the 3D view |
| Raise a point apart from its copies | Alt-drag it in the 3D view |
| Add a point | Double-click a line |
| Switch between corner and smooth | Double-click a point |

The marked part of the face on the right is the one that gets repeated. The piece may reach outside it.

Designs are saved in your browser. STL files have not been test-printed yet, so check them in your slicer first.

## Development

```sh
npm install
npm run dev        # dev server with hot reload
npm test
npm run typecheck
npm run build
```

Built with Vue, three.js and [Manifold](https://github.com/elalish/manifold). Design notes (in Japanese) are in [DESIGN.md](DESIGN.md).

## License

[MIT](LICENSE)
