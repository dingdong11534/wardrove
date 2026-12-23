# Sample Garment Photo Sources

11 standalone garment photographs downloaded locally under `backend/sample_photos/` from Wikimedia Commons under Creative Commons or Public Domain licenses. Zero hotlinking.

Every image was visually inspected and imported through `POST /api/garments/upload` with `is_sample=true`, so background removal (`u2netp.onnx`) runs identically to user uploads and all sample items can be removed in one action from Settings.

| Local file | Garment | Wikimedia title | Author / credit | License | Source page |
|---|---|---|---|---|---|
| `blue_khadi_kurta.jpg` | Blue Khadi Kurta | `File:Blue khadi kurta.jpg` | Purva4u (talk) (Uploads) | [CC BY-SA 3.0](http://creativecommons.org/licenses/by-sa/3.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Blue_khadi_kurta.jpg) |
| `chino_pants.jpg` | Chino Trousers | `File:Chino pants.jpg` | Kuha455405 | [CC BY-SA 3.0](http://creativecommons.org/licenses/by-sa/3.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Chino_pants.jpg) |
| `blue_business_shirt.jpg` | Blue Business Shirt | `File:Blue Business Shirt.jpg` | Unknown | [CC BY-SA 3.0](http://creativecommons.org/licenses/by-sa/3.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Blue_Business_Shirt.jpg) |
| `jeans.jpg` | Classic Blue Jeans | `File:Jeans.jpg` | uploaded by Juanmak | Public domain | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Jeans.jpg) |
| `t_shirt.jpg` | White Flat-Lay T-Shirt | `File:T-shirt.jpg` | Lateiner | [CC BY-SA 3.0](http://creativecommons.org/licenses/by-sa/3.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:T-shirt.jpg) |
| `classic_dress.jpg` | Structured Dress | `File:Dress.jpg` | Md. Mainul Islam | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Dress.jpg) |
| `woven_dupatta.jpg` | Woven Dupatta | `File:Dupatta.jpg` | Skasturee | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Dupatta.jpg) |
| `white_shoes.jpg` | White Casual Shoes | `File:A pair of white shoes.jpg` | JustinLiang522 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:A_pair_of_white_shoes.jpg) |
| `canvas_sneakers.jpg` | Canvas Low Sneakers | `File:Converse Jack Purcell sneakers on white canvas.jpg` | Mizael Contreras | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Converse_Jack_Purcell_sneakers_on_white_canvas.jpg) |
| `lake_blue_loafers.jpg` | Lake Blue Loafers | `File:Handmade Lake Blue Loafers Shoe.jpg` | Peachyeung316 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Handmade_Lake_Blue_Loafers_Shoe.jpg) |
| `black_loafers.jpg` | Black Leather Loafers | `File:Loafers for Men in Black.jpg` | Arun114 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Loafers_for_Men_in_Black.jpg) |

Known minor cutout limitation on `chino_pants.jpg`: the enclosed white triangle between trouser legs is kept as foreground by `u2netp.onnx` (4.4 MB lightweight model). Users can swap in their own photos or retry with the classical cutout option.
