"""Pictures that the Word and PowerPoint files use: Office does not draw every SVG the same."""
from art import *
from build_kit import IMG, NIGHT, Press

if __name__ == "__main__":
    with Press() as p:
        thread = cord([(-60, 60), (420, 104), (980, 44), (1560, 100), (2120, 40), (2560, 76)], 9, glow=False)
        p.png("source/office/thread-light.png", f"<style>svg{{display:block}}</style>{svg(2480, 150, thread)}", 2480, 150)
        for title, pic, pos, fade in (("cover", "scene-knot", "-330px 120px/1900px auto", f"to left,{NIGHT} 30%,{NIGHT}00 56%"), ("section", "scene-strands", "-180px 50%/1920px auto", f"to left,{NIGHT} 34%,{NIGHT}00 60%"),
                                      ("content", "scene-line", "0 420px/1920px auto", f"to bottom,{NIGHT} 46%,{NIGHT}00 92%"), ("close", "scene-seal", "50% 190px/1920px auto", f"to bottom,{NIGHT} 26%,{NIGHT}00 44%")):
            p.png(f"source/office/slide-{title}.jpg", f'<div style="width:1920px;height:1080px;background:linear-gradient(to bottom,{NIGHT} 12%,{NIGHT}00 34%),linear-gradient({fade}),url(file://{IMG}/{pic}.jpg) {pos} no-repeat {NIGHT}"></div>', 1920, 1080)
        p.png("source/office/proposal-cover.jpg", f'<div style="width:1240px;height:1754px;background:linear-gradient(to bottom,{NIGHT} 40%,{NIGHT}00 56%),url(file://{IMG}/scene-knot.jpg) -560px 700px/2300px auto no-repeat {NIGHT}"></div>', 1240, 1754)
