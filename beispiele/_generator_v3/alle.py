"""Regenerate all four v3 demo projects: python beispiele/_generator_v3/alle.py"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import glashuette  # noqa: E402
import kranhafen  # noqa: E402
import nordtor  # noqa: E402
import weidengrund  # noqa: E402

for module in (kranhafen, weidengrund, glashuette, nordtor):
    module.main()
