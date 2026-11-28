"""Campus pins for the judging scenario and the existing live configuration."""

import os

JUDGES_CAMPUS = {'label': 'University of Jordan', 'lat': 32.01434, 'lng': 35.86861}
JUDGES_PICKUP = {'label': 'Khalda · Library meeting point', 'lat': 31.996, 'lng': 35.847}
LIVE_CAMPUS = {'label': 'Al-Ahliyya Amman University', 'lat': 32.04695, 'lng': 35.7786}


def campus_location():
    return JUDGES_CAMPUS if os.getenv('CAMPUS_MODE') == 'prototype' else LIVE_CAMPUS
