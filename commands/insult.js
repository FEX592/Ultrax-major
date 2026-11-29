const { errorBox } = require('../lib/styleBox');
const insults = [
    "You're proof that even evolution takes a break sometimes.",
    "You're the reason they put directions on shampoo bottles.",
    "You're like a cloud. Always floating around with no real purpose.",
    "You're like a candle in the wind... useless when things get tough.",
    "You're proof that not everyone needs a filter to be unappealing.",
    "You're like a broken pencil— Pointless.",
    "You're living proof that even mistakes can be productive.",
    "You're not lazy; you're just highly motivated to do nothing.",
    "Your brain's running Windows 95—slow and outdated.",
    "We're chatting over the phone, but I can perceive your bad breath all the way from here",
    "Don't worry, we'll contribute money and get you a tooth brush ok",
    " Your aura is so negative, I'm surprised the Wi-Fi doesn't disconnect when you walk in.",
    " You're like a cloud - when you disappear, everywhere becomes brighter",
    " Your fashion sense is so outdated, I'm pretty sure your clothes are judging you.",
    " You're so irrelevant, I thought you were a deleted WhatsApp message 😭",
    " Politicians can use you as a campaign slogan",
    " You're like MTN data plan – expensive, slow, and always running out",
    "You’re the reason God created the middle finger.",
    "Your face makes onions cry 😭",
    "You're more disappointing than a cake without sugar",
    "You have an entire life to be an idiot. Why not take today off?",
    "I thought of you today. It reminded me to take out the trash.",
    "Did the mental hospital test too many drugs on you today?",
    "Beauty is only skin deep, but ugly goes clean to the bone. I didn't call names 😂🙌🏼",
    "Light travels faster than sound which is why you seemed bright until you spoke.",
    "Somewhere out there is a tree tirelessly producing oxygen for you. You owe it an apology",
    "Mirrors can’t talk. Lucky for you, they can’t laugh, either.",
    "If I had a face like yours, I would sue my parents.",
    "You’re the reason the gene pool needs a lifeguard.",
    "If laughter is the best medicine, your face must be curing the world 😊",
    "I’m glad to see you’re not letting education get in the way of your ignorance.",
    "If I wanted to kill myself, I would climb to your ego and jump to your IQ. 💀",
    "Don’t be ashamed of who you are. That’s your parent’s job.",
    "People like you are the reason God doesn’t talk to us anymore.",
    "You can't ever be well coz your problem will need two Jesus",
    "You’re about as useful as a screen door on a submarine",
    "I believed in evolution until I met you.",
    "Isn’t it dangerous to use your whole vocabulary in one sentence?",
    "If I had a dollar for every time you said something smart, I’d be broke asf",
    "I’m jealous of all the people who haven’t met you.",
    "You look like something I would draw with my toes",
    "I’d say you’re ‘dumb as a rock,’ but at least a rock can hold a door open.",
    "First off: Brush your teeth.",
    "I find the fact that you’ve lived this long both surprising and disappointing.",
    "If you were the light at the end of the tunnel, I’d turn back",
    "Were you born this stupid or did you take lessons?",
    "You should really come with a warning label.",
    "Stupidity isn’t a crime, so you’re free to go.",
    "It's too bad you can’t Photoshop your ugly personality.",
    "The people who tolerate you on a daily basis are the real heroes of planet earth",
    "Jesus might love you, but everyone else definitely thinks you’re an idiot.",
    "You look like a ‘before’ picture",
    "Your only purpose in life is to become an organ donor.",
    "You fear success, but you really have nothing to worry about.",
    "The last time I saw a face like yours, I fed it a banana.",
    "As an outsider, what do you think of the human race?",
    "I never knew humans could live without a brain, but you proved me wrong",
    "How much of a refund do you expect on your head, since it’s empty?",
    "You're literally a waste of space on Earth",
    "How much of a refund do you expect on your head, since it’s empty?",
    "Brains aren’t everything. In your case, they’re nothing.",
    "Two wrongs don’t make a right. Take your parents, for instance",
    "I’d slap you but I don’t want to make your face look any better.",
    "I will slap you so hard even Google won’t be able to find you.",
    "One day, I hope you’ll choke on the crap you talk.",
    "You have a face only a mother could love.",
    "Well, the jerk store called, and they’re running out of you",
    "Do you annoy people as a hobby, or is that just your personality?",
    "How about you slip into something more comfortable… like a coma?",
    "Hide! The garbage truck is coming!",
    "You're a clattering collection of caliginous clutter!",
    "You're a son of a motherless goat.",
    "You remind me of sweat from a baboon’s balls.",
    "It looks like your face caught fire and someone tried to put it out with Poseidon’s trident",
    "You could act a horror movie without wearing a costume",
    "It a wonder you dare show the world your hideous face",
    "I'm honestly disappointed that amongst millions of genes that fought for survival, you prevailed 😔",
    "You're not completely worthless, you can always be used as a bad example",
    "Your mom's so slow it took her 9 months to make a joke.",
    "Your stupidity should be treated as a piece of art",
    "You are proof of 'looks fade, but stupid is forever'",
    "When God put teeth in your mouth he ruined a perfectly good asshole",
    "They say looks can be deceiving, but you’re actually as stupid as you look",
    "When you were born, the world really needed an undo button",
    "You'll win a World Record for being the most useless person ever.",
    "Out of all the sperm to win the race, you did. Isn't that disappointing? 😔",
    "Imagine how many crises would have been averted if your parents bothered to use a condom",
    "Our parents told us we could be anything, and you chose disappointment",
    "You’re a sentient menstrual cramp.",
    "You have the fashion sense of a GTA character whose textures haven't fully loaded yet.",
    "You look like you were designed by a committee that couldn't agree on a theme.",
    "Your haircut looks like it was performed by a very talented lawnmower.",
    "You look like a default character in a game that’s still in early access.",
    "You have the processing speed of Internet Explorer on a dial-up connection.",
    "Your brain is like a 56k modem trying to stream 4K video. I can hear the screeching from here.",
    "You’re the human equivalent of a '404 Error: Brain Not Found' page.",
    "If your brain were a computer, it would still be running Windows 95 on a floppy disk.",
    "If knowledge is power, you’re a total blackout.",
    "Your logic is like a circle: it has no point and eventually just leads back to where you started.",
    "You have two brain cells left, and they’re currently fighting for third place.",
    "In the world of physics, your brain represents a perfect vacuum: a space entirely devoid of matter",
    "I’ve seen more brain activity in a bowl of lukewarm oatmeal.",
    "Your mind is like a sieve, but even the big chunks of information manage to slip through.",
    "You have a 'one-track mind,' and even that track is currently under construction.",
    "Your thoughts have to travel through so much empty space that they get bored and quit halfway through.",
    "You’re not 'slow,' you’re just operating on a 15-second delay from reality.",
    "If thoughts were raindrops, your brain would be the Sahara Desert.",
    "You’re proof that you can live a full life without ever using your prefrontal cortex.",
    "If stupidity was a superpower, you’d be an Avenger.",
    "Your birth certificate is just an apology letter from the condom factory.",
    "God was just practicing when He made you."


];

async function insultCommand(sock, chatId, message) {
    try {
        if (!message || !chatId) {
            console.log('Invalid message or chatId:', { message, chatId });
            return;
        }

        let userToInsult;

        // Check for mentioned users
        if (message.message?.extendedTextMessage?.contextInfo?.mentionedJid?.length > 0) {
            userToInsult = message.message.extendedTextMessage.contextInfo.mentionedJid[0];
        }
        // Check for replied message
        else if (message.message?.extendedTextMessage?.contextInfo?.participant) {
            userToInsult = message.message.extendedTextMessage.contextInfo.participant;
        }

        if (!userToInsult) {
            await sock.sendMessage(chatId, {
                text: 'please mention someone or reply to their message so i can insult them boss 😌'
            });
            return;
        }

        const insult = insults[Math.floor(Math.random() * insults.length)];

        // Add delay to avoid rate limiting
        await new Promise(resolve => setTimeout(resolve, 1000));

        await sock.sendMessage(chatId, {
            text: `Hey @${userToInsult.split('@')[0]}, ${insult}`,
            mentions: [userToInsult]
        });
    } catch (error) {
        console.error('Error in insult command:', error);
        if (error.data === 429) {
            await new Promise(resolve => setTimeout(resolve, 2000));
            try {
                await sock.sendMessage(chatId, {
                    text: 'please try again in a few seconds.'
                });
            } catch (retryError) {
                console.error('Error sending retry message:', retryError);
            }
        } else {
            try {
                await sock.sendMessage(chatId, {
                    text: errorBox(`An error occurred while sending the insult.`)
                });
            } catch (sendError) {
                console.error('Error sending error message:', sendError);
            }
        }
    }
}

module.exports = { insultCommand };
