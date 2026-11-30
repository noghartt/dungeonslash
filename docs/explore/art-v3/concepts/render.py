"""Render native palette-indexed PNGs and pixel-exact display copies."""
import sys
sys.dont_write_bytecode=True
from figures import fight
from shrine import vista,nave,abbey,rotunda,shrine
for paint in (vista,nave,abbey,rotunda,fight,shrine):paint()
