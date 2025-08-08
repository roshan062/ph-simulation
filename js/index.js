// script.js

const substanceSelect = document.getElementById('substance');
const phLevel = document.getElementById('ph-level');
const ionsInfo = document.getElementById('ions');
const phIndicator = document.getElementById('ph-level-indicator');

const substances = {
    "water": { pH: 7, ions: "Equal amounts of H⁺ and OH⁻" },
    "vinegar": { pH: 2, ions: "High concentration of H⁺ ions" },
    "lemon-juice": { pH: 2.5, ions: "High concentration of H⁺ ions" },
    "soap": { pH: 12, ions: "High concentration of OH⁻ ions" }
};

function updateSimulation() {
    const selectedSubstance = substanceSelect.value;
    const substanceData = substances[selectedSubstance];

    // Update pH level and ion information
    phLevel.textContent = `pH: ${substanceData.pH}`;
    ionsInfo.textContent = `Ion Information: ${substanceData.ions}`;

    // Calculate and move the pH indicator on the scale
    const scaleWidth = document.getElementById('ph-scale').offsetWidth;
    const phPosition = (substanceData.pH / 14) * scaleWidth;
    phIndicator.style.left = `${phPosition}px`;

    // Change the color of the pH scale based on pH
    let scaleColor = '';
    if (substanceData.pH < 7) {
        scaleColor = 'linear-gradient(to right, red, yellow)';
    } else if (substanceData.pH === 7) {
        scaleColor = 'linear-gradient(to right, green, yellow, blue)';
    } else {
        scaleColor = 'linear-gradient(to right, blue, green)';
    }

    document.querySelector('.ph-meter').style.background = scaleColor;
}

// Event listener for substance change
substanceSelect.addEventListener('change', updateSimulation);

// Initialize the simulation
updateSimulation();
