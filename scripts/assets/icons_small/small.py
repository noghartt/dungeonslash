"""The 12 x 12 status and wound icons of assets v2, hand-pixelled on the v2 palette.

At this size a reduced painting is mush (tried: local/assets-v2/review/icons-ui/small-auto.png), so these are drawn
pixel by pixel after the designs of the generated sheet `m1` (scripts/assets/manifests/icons/small.json): one bold
symbol each, an ink outline, the v2 accent ramps (crimson, ember, frost) for what glows.
`pack_icons.py small` renders them into the 1x directory; `pack` puts them on small.png.
"""

LEGEND = {
    '.': None, 'k': ('stone', 0), 'K': ('stone', 2),
    'a': ('blood', 2), 'b': ('blood', 4), 'c': ('blood', 5), 'd': ('crimson', 1), 'e': ('crimson', 2), 'f': ('blood', 7),
    'g': ('gold', 3), 'h': ('gold', 5), 'i': ('gold', 6), 'j': ('gold', 7),
    'm': ('ember', 0), 'n': ('ember', 1), 'o': ('ember', 2),
    'p': ('bone', 3), 'q': ('bone', 5), 'r': ('bone', 6), 's': ('bone', 7),
    't': ('steel', 3), 'u': ('steel', 5), 'v': ('steel', 7), 'w': ('steel', 8),
    'x': ('frost', 0), 'y': ('frost', 1), 'z': ('frost', 2), 'N': ('night', 4), 'M': ('night', 6),
    'A': ('sick', 3), 'B': ('sick', 5), 'C': ('sick', 6), 'D': ('sick', 7),
    'T': ('teal', 4), 'U': ('teal', 6),
    'V': ('violet', 3), 'W': ('violet', 5), 'X': ('violet', 6),
    'F': ('flesh', 3), 'G': ('flesh', 4), 'H': ('flesh', 5),
    'R': ('rust', 3), 'S': ('rust', 5), 'Q': ('rust', 7),
}

ART = {
    # ---- statuses ---------------------------------------------------------------------------------------------
    'status/bleed': """
        ............
        .....kk.....
        ....kdek....
        ....kdek....
        ...kdeddk...
        ...kdeddk...
        ..kdedddck..
        ..kdeddcck..
        ..kddddcbk..
        ..kcdccbbk..
        ...kcbbbk...
        ....kkkk....
    """,
    'status/blight': """
        ............
        ...kkkkkk...
        ..kCDCCBBk..
        .kCDCCCBBAk.
        .kCkkCCkkAk.
        .kCkkCBkkAk.
        .kCCCkBBBAk.
        ..kBCBBBAk..
        ..kBkBkBAk..
        ..kkkkkkkk.k
        .........kBk
        ..........k.
    """,
    'status/burn': """
        ............
        ......k.....
        .....kmk....
        ....kmnk.k..
        ...kmnnkkmk.
        ...kmnomkmk.
        ..kmnoonmnk.
        ..kmnojonmk.
        ..kmnojjnmk.
        ..kmnojonmk.
        ...kmnnnmk..
        ....kkkkk...
    """,
    'status/frostbite': """
        ............
        .....kzk....
        ..kk.kyk.kk.
        .kzykkykkyzk
        ..kyykykyyk.
        ...kkyzykk..
        .kyyyzzzyyyk
        ...kkyzykk..
        ..kyykykyyk.
        .kzykkykkyzk
        ..kk.kyk.kk.
        .....kzk....
    """,
    'status/shocked': """
        ............
        ......kkkk..
        .....kjjik..
        ....kjjik...
        ...kjjik....
        ..kjjjjjjk..
        ...kkkjjik..
        ....kjjik...
        ...kjjik....
        ...kjik.....
        ..kjik......
        ..kkk.......
    """,
    'status/stun': """
        ............
        .....kk.....
        ....kjjk....
        ...kjjjjk...
        ....kjjk....
        .kk..kk..kk.
        kjjk....kjjk
        jjjjk..kjjjj
        kjjk.kk.kjjk
        .kk.kiik.kk.
        ....kiik....
        .....kk.....
    """,
    'status/blind': """
        ............
        .........kk.
        ..kkkkkkkdek
        .kpqrrrrkdek
        kpqrsskdekpk
        kqrskkdeksqk
        kqrkkdekkrqk
        kpqkdeksrqpk
        .kkdekrrqpk.
        .kdekkkkkk..
        kdek........
        .kk.........
    """,
    'status/marked': """
        ............
        .....kk.....
        ....kdek....
        ..kkkdekkk..
        .kdekkkkdek.
        kdek.kk.kdek
        kddkkdekkdek
        kdek.kk.kdck
        .kdekkkkdck.
        ..kkkdckkk..
        ....kdck....
        .....kk.....
    """,
    'status/guard': """
        ............
        .kkkkkkkkkk.
        kwvvvvuuuutk
        kwvvvuuuuttk
        kvvvwuuuuttk
        kvvwvuuutttk
        kvvvvuuutttk
        .kvvuuuuttk.
        .kvuuuutttk.
        ..kuuutttk..
        ...kuuttk...
        ....kkkk....
    """,
    'status/riposte': """
        ............
        kk........kk
        kwk......kwk
        .kwk....kvk.
        ..kwk..kvk..
        ...kwkkvk...
        ....kwvk....
        ...kkvwkk...
        .kkkvkkwkkk.
        khhkk..kkhhk
        .khk....khk.
        ..k......k..
    """,
    'status/regen': """
        ............
        ..kkk..kkk..
        .kCDCkkCCBk.
        kCDCCCCCCBAk
        kCCCCssCCBAk
        kCCCCssCBBAk
        kCCssssssBAk
        .kCssssssAk.
        .kBCCssBBAk.
        ..kBBssBAk..
        ...kBBAAk...
        ....kkkk....
    """,
    'status/hallowed': """
        ............
        ..kkkkkkkk..
        .kjjiiiihhk.
        kjik....khhk
        .kjjiiiihhk.
        ..kkkkkkkk..
        .....kk.....
        ....kjik....
        ..kkkjikkk..
        ..kjjjiihk..
        ..kkkjikkk..
        ....kkkk....
    """,
    'status/frenzy': """
        ............
        ............
        ..kkkkkkkk..
        .kcddddddck.
        kcdkkkkkkdck
        kdkskkkkskdk
        kdkkaaaakkdk
        kdkskaakskdk
        kcdkkkkkkdck
        .kcbbbbbbck.
        ..kkkkkkkk..
        ............
    """,
    'status/drowning': """
        ............
        ......kk....
        .kk..kzyk...
        kzyk.kyxk...
        kyxk..kk.kk.
        .kk.....kzxk
        .........kk.
        .kkk..kkk..k
        kyyykkyyykky
        xxxyyxxxyyxx
        NxxxxNxxxxNx
        kNNNNkNNNNkN
    """,
    # ---- wounds -----------------------------------------------------------------------------------------------
    'wound/fracture': """
        ............
        ........kkk.
        .......ksssk
        ......krsssk
        .....krrkkk.
        ....kqrk....
        ...kkkk..e..
        .e...kkkk...
        ....kqrk....
        ..kkqrrk....
        .ksssrk.....
        .kssskk.....
    """,
    'wound/mangled': """
        ............
        .......kkk..
        ......kssrk.
        ..kkk.krsrk.
        .kcdckkrqk..
        kcdddcrqk...
        kdedddck....
        kdddbdcck...
        kcdbbccbk...
        .kcckbbak...
        ..kk.kak....
        ......k.....
    """,
    'wound/severed': """
        ............
        ...k.k.k....
        ..kGkGkGk.k.
        ..kGkGkGkkGk
        ..kHGHGHGkGk
        ..kHHHHHGGFk
        ..kHHGHHGFk.
        ..kGHHHGFFk.
        ...kGGGFFk..
        ...kdsedck..
        ....kdcdk...
        .....k.k....
    """,
    'wound/concussion': """
        ............
        .......kk...
        ..kkkkkjjk..
        .ksssskjjjjk
        ksssrksrkjk.
        kssrrrkkrkk.
        kskkrrkkqqk.
        kskkrqkkqpk.
        krrrkkqqqpk.
        .krqqqqppk..
        ..kqkqkpk...
        ...kkkkk....
    """,
    'wound/eyeInjured': """
        ............
        ............
        ..kkkkkkkk..
        .kssssssrrk.
        kssdkkksdrqk
        ksdkxykdsrqk
        ksskxxksdrqk
        .kdskkksrqk.
        ..kkkkdkkk..
        ......kdk...
        ......kek...
        .......k....
    """,
    'wound/eyeLost': """
        ............
        kk........kk
        kSkk....kkSk
        .kSSkkkkSSk.
        ..kkRRRRkk..
        ..kRSSSRRk..
        .kRSQSRRRRk.
        .kRSSRRRRRk.
        ..kRRRRRRk..
        ...kRRRRk...
        ....kkkk....
        ............
    """,
    'wound/infection': """
        ............
        ...kkkkkk...
        ..kcbbbbck..
        .kcbDDCCbck.
        kcbDjDCCBbck
        kbDDDCCCBBbk
        kbCCCCCBBAbk
        kbCCCBBBAAbk
        kcbBBBAAAbck
        .kcbbAAbbck.
        ..kccbbcck..
        ...kkkkkk...
    """,
    'wound/sepsis': """
        ............
        ..kkk..kkk..
        .kVWVkkVVak.
        kVWVVBVVVVak
        kVVBVBVVBVak
        kVVBBVVBBVak
        kVVVBVBBVVak
        .kVVBBBVVak.
        .kaVVBVVaak.
        ..kaVBVaak..
        ...kaaaak...
        ....kkkk....
    """,
    'wound/deathsDoorRecovery': """
        ............
        ...kkkkkk...
        ..kssssrrk..
        .kwwwwwwvvk.
        .kvwwwvvvuk.
        kssssrrrrqqk
        kskkrrqkkqpk
        kskkrqqkkqpk
        krrrqkkqqppk
        .krqqqqqppk.
        ..kqkqkqpk..
        ...kkkkkk...
    """,
}
